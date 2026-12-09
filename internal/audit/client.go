package audit

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type relayClient struct {
	httpClient    *http.Client
	rootURL       string // scheme + host + optional subpath without trailing /v1
	v1URL         string // rootURL + /v1
	host          string
	domain        string
	apiKey        string
	format        string // "anthropic" | "openai"
	allowPrivate  bool
}

type apiResponse struct {
	Status  int
	Headers http.Header
	Body    []byte
	Elapsed time.Duration
}

type sseEvent struct {
	Event string
	Data  string
	Raw   map[string]any
}

var reservedCIDRs = func() []*net.IPNet {
	cidrs := []string{
		"0.0.0.0/8",
		"10.0.0.0/8",
		"100.64.0.0/10", // CGNAT & Tailscale
		"127.0.0.0/8",
		"169.254.0.0/16",
		"172.16.0.0/12",
		"192.0.0.0/24",
		"192.0.2.0/24",
		"192.168.0.0/16",
		"198.18.0.0/15",
		"198.51.100.0/24",
		"203.0.113.0/24",
		"224.0.0.0/4",
		"240.0.0.0/4",
		"::/128",
		"::1/128",
		"fc00::/7",
		"fe80::/10",
		"ff00::/8",
	}
	out := make([]*net.IPNet, 0, len(cidrs))
	for _, c := range cidrs {
		_, ipnet, err := net.ParseCIDR(c)
		if err == nil {
			out = append(out, ipnet)
		}
	}
	return out
}()

// isBlockedIP blocks loopback, private, link-local, and Tailscale/CGNAT addresses to prevent SSRF.
func isBlockedIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	if ip4 := ip.To4(); ip4 != nil {
		ip = ip4
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return true
	}
	for _, block := range reservedCIDRs {
		if block.Contains(ip) {
			return true
		}
	}
	return false
}

func newRelayClient(rawURL, apiKey, format string) (*relayClient, error) {
	return newRelayClientWithOpts(rawURL, apiKey, format, false)
}

func newRelayClientWithOpts(rawURL, apiKey, format string, allowPrivate bool) (*relayClient, error) {
	cleaned := strings.TrimSpace(rawURL)
	if cleaned == "" {
		return nil, fmt.Errorf("baseUrl is required")
	}
	if !strings.HasPrefix(cleaned, "http://") && !strings.HasPrefix(cleaned, "https://") {
		cleaned = "https://" + cleaned
	}
	u, err := url.Parse(cleaned)
	if err != nil || u.Host == "" {
		return nil, fmt.Errorf("invalid baseUrl: %s", rawURL)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return nil, fmt.Errorf("unsupported URL scheme: %s", u.Scheme)
	}

	hostname := strings.ToLower(u.Hostname())
	if !allowPrivate {
		if hostname == "localhost" || strings.HasSuffix(hostname, ".local") || strings.HasSuffix(hostname, ".internal") {
			return nil, fmt.Errorf("private or local hostnames are not allowed")
		}
		if ip := net.ParseIP(hostname); ip != nil && isBlockedIP(ip) {
			return nil, fmt.Errorf("private or reserved IP addresses are not allowed")
		}
	}

	path := strings.TrimRight(u.Path, "/")
	path = strings.TrimSuffix(path, "/messages")
	path = strings.TrimSuffix(path, "/chat/completions")
	path = strings.TrimSuffix(path, "/responses")
	path = strings.TrimSuffix(path, "/v1beta")
	path = strings.TrimSuffix(path, "/v1")

	root := (&url.URL{Scheme: u.Scheme, Host: u.Host, Path: path}).String()
	root = strings.TrimRight(root, "/")

	f := strings.ToLower(strings.TrimSpace(format))
	if f != "anthropic" && f != "openai" && f != "gemini" {
		f = "auto"
	}

	baseDialer := &net.Dialer{
		Timeout:   10 * time.Second,
		KeepAlive: 30 * time.Second,
	}

	tr := &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			for _, ipAddr := range ips {
				if !allowPrivate && isBlockedIP(ipAddr.IP) {
					return nil, fmt.Errorf("blocked SSRF target IP %s for host %s", ipAddr.IP.String(), host)
				}
			}
			var lastErr error
			for _, ipAddr := range ips {
				conn, err := baseDialer.DialContext(ctx, network, net.JoinHostPort(ipAddr.IP.String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			if lastErr != nil {
				return nil, lastErr
			}
			return nil, fmt.Errorf("no reachable IP for %s", host)
		},
		TLSClientConfig:     &tls.Config{MinVersion: tls.VersionTLS12},
		TLSHandshakeTimeout: 10 * time.Second,
		MaxIdleConns:        20,
		IdleConnTimeout:     30 * time.Second,
	}

	client := &http.Client{
		Transport: tr,
		Timeout:   45 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	return &relayClient{
		httpClient:   client,
		rootURL:      root,
		v1URL:        root + "/v1",
		host:         u.Host,
		domain:       rootDomain(hostname),
		apiKey:       strings.TrimSpace(apiKey),
		format:       f,
		allowPrivate: allowPrivate,
	}, nil
}

func rootDomain(host string) string {
	host = strings.ToLower(strings.TrimSpace(host))
	if net.ParseIP(host) != nil {
		return host
	}
	parts := strings.Split(host, ".")
	if len(parts) <= 2 {
		return host
	}
	last := parts[len(parts)-1]
	prev := parts[len(parts)-2]
	if len(last) == 2 && (prev == "co" || prev == "com" || prev == "org" || prev == "net" || prev == "gov") && len(parts) >= 3 {
		return strings.Join(parts[len(parts)-3:], ".")
	}
	return strings.Join(parts[len(parts)-2:], ".")
}

func (c *relayClient) do(ctx context.Context, method, fullURL string, payload any, extraHeaders map[string]string) (*apiResponse, error) {
	var bodyBytes []byte
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return nil, err
		}
		bodyBytes = b
	}

	for attempt := 0; attempt < 2; attempt++ {
		var bodyReader io.Reader
		if bodyBytes != nil {
			bodyReader = bytes.NewReader(bodyBytes)
		}
		req, err := http.NewRequestWithContext(ctx, method, fullURL, bodyReader)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", "WaterMelon-RelayPulse/1.0")
		if payload != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		if c.apiKey != "" {
			req.Header.Set("Authorization", "Bearer "+c.apiKey)
			req.Header.Set("x-api-key", c.apiKey)
		}
		req.Header.Set("anthropic-version", "2023-06-01")
		for k, v := range extraHeaders {
			if v == "" {
				req.Header.Del(k)
			} else {
				req.Header.Set(k, v)
			}
		}

		t0 := time.Now()
		resp, err := c.httpClient.Do(req)
		elapsed := time.Since(t0)
		if err != nil {
			return nil, err
		}
		data, readErr := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		resp.Body.Close()
		if readErr != nil {
			return nil, readErr
		}
		out := &apiResponse{
			Status:  resp.StatusCode,
			Headers: resp.Header,
			Body:    data,
			Elapsed: elapsed,
		}
		if resp.StatusCode == http.StatusTooManyRequests && attempt == 0 && !isQuotaBody(data) {
			wait := 1200 * time.Millisecond
			if ra := strings.TrimSpace(resp.Header.Get("Retry-After")); ra != "" {
				if sec, err := strconv.Atoi(ra); err == nil && sec > 0 {
					d := time.Duration(sec) * time.Second
					if d > 2500*time.Millisecond {
						d = 2500 * time.Millisecond
					}
					wait = d
				}
			}
			select {
			case <-ctx.Done():
				return out, ctx.Err()
			case <-time.After(wait):
				continue
			}
		}
		return out, nil
	}
	return nil, fmt.Errorf("request attempts exhausted")
}

func isQuotaBody(data []byte) bool {
	s := strings.ToLower(string(data))
	return strings.Contains(s, "insufficient_quota") ||
		strings.Contains(s, "insufficient_balance") ||
		strings.Contains(s, "credit balance") ||
		strings.Contains(s, "exceeded your current quota") ||
		strings.Contains(s, "billing_hard_limit")
}

func (c *relayClient) doStream(ctx context.Context, fullURL string, payload any) (int, http.Header, []sseEvent, time.Duration, time.Duration, error) {
	b, err := json.Marshal(payload)
	if err != nil {
		return 0, nil, nil, 0, 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, fullURL, bytes.NewReader(b))
	if err != nil {
		return 0, nil, nil, 0, 0, err
	}
	req.Header.Set("User-Agent", "WaterMelon-RelayPulse/1.0")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	if c.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
		req.Header.Set("x-api-key", c.apiKey)
	}
	req.Header.Set("anthropic-version", "2023-06-01")

	t0 := time.Now()
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return 0, nil, nil, 0, 0, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		return resp.StatusCode, resp.Header, []sseEvent{{Event: "http_error", Data: string(raw)}}, time.Since(t0), time.Since(t0), nil
	}

	var events []sseEvent
	var ttft time.Duration
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)

	curEvent := ""
	var dataBuf []string

	flush := func() {
		if curEvent == "" && len(dataBuf) == 0 {
			return
		}
		joined := strings.Join(dataBuf, "\n")
		ev := sseEvent{Event: curEvent, Data: joined}
		if joined != "" && joined != "[DONE]" {
			var m map[string]any
			if json.Unmarshal([]byte(joined), &m) == nil {
				ev.Raw = m
				if ev.Event == "" {
					if t, ok := m["type"].(string); ok {
						ev.Event = t
					}
				}
			}
		}
		if ttft == 0 && (ev.Event == "content_block_delta" || ev.Event == "chat.completion.chunk" || len(events) > 0) {
			ttft = time.Since(t0)
		}
		events = append(events, ev)
		curEvent = ""
		dataBuf = nil
	}

	for scanner.Scan() {
		line := scanner.Text()
		if line == "" {
			flush()
			continue
		}
		if strings.HasPrefix(line, ":") {
			continue
		}
		if strings.HasPrefix(line, "event:") {
			curEvent = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		} else if strings.HasPrefix(line, "data:") {
			dataBuf = append(dataBuf, strings.TrimSpace(strings.TrimPrefix(line, "data:")))
		}
	}
	flush()
	total := time.Since(t0)
	if ttft == 0 {
		ttft = total
	}
	return resp.StatusCode, resp.Header, events, ttft, total, scanner.Err()
}

func (c *relayClient) fetchModels(ctx context.Context) ([]string, int, http.Header, error) {
	resp, err := c.do(ctx, http.MethodGet, c.v1URL+"/models", nil, nil)
	if err != nil {
		return nil, 0, nil, err
	}
	var parsed struct {
		Data   []json.RawMessage `json:"data"`
		Models []json.RawMessage `json:"models"`
	}
	var models []string
	seen := map[string]bool{}
	addModel := func(id string) {
		id = strings.TrimSpace(id)
		if id != "" && !seen[id] {
			seen[id] = true
			models = append(models, id)
		}
	}
	extractItem := func(raw json.RawMessage) {
		var s string
		if json.Unmarshal(raw, &s) == nil {
			addModel(s)
			return
		}
		var obj struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if json.Unmarshal(raw, &obj) == nil {
			if obj.ID != "" {
				addModel(obj.ID)
			} else if obj.Name != "" {
				addModel(strings.TrimPrefix(obj.Name, "models/"))
			}
		}
	}
	if json.Unmarshal(resp.Body, &parsed) == nil {
		for _, item := range parsed.Data {
			extractItem(item)
		}
		for _, item := range parsed.Models {
			extractItem(item)
		}
	}
	if len(models) == 0 {
		if gResp, gErr := c.do(ctx, http.MethodGet, c.rootURL+"/v1beta/models", nil, map[string]string{
			"x-goog-api-key": c.apiKey,
		}); gErr == nil && gResp != nil && gResp.Status < 400 {
			var gp struct {
				Data   []json.RawMessage `json:"data"`
				Models []json.RawMessage `json:"models"`
			}
			if json.Unmarshal(gResp.Body, &gp) == nil {
				for _, item := range gp.Data {
					extractItem(item)
				}
				for _, item := range gp.Models {
					extractItem(item)
				}
			}
			if len(models) > 0 {
				return models, gResp.Status, gResp.Headers, nil
			}
		}
	}
	return models, resp.Status, resp.Headers, nil
}
