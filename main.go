package main

import (
	"compress/gzip"
	"context"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"llm-relay-checker/internal/audit"
	"llm-relay-checker/internal/ratelimit"
	"llm-relay-checker/internal/store"
)

//go:embed all:web/dist
var webFS embed.FS

func main() {
	defaultAddr := ":8090"
	if p := os.Getenv("PORT"); p != "" {
		defaultAddr = ":" + p
	}
	defaultDB := filepath.Join("data", "reputation_db.json")
	if envDB := os.Getenv("RELAY_CHECKER_DB"); envDB != "" {
		defaultDB = envDB
	}
	adminKey := strings.TrimSpace(os.Getenv("ADMIN_KEY"))

	addr := flag.String("addr", defaultAddr, "HTTP listen address")
	dbPath := flag.String("db", defaultDB, "Path to reputation JSON database")
	flag.Parse()

	db, err := store.New(*dbPath)
	if err != nil {
		log.Fatalf("init db: %v", err)
	}

	auditLimiter := ratelimit.New(10, 15*time.Minute, 4)
	probeLimiter := ratelimit.New(30, 15*time.Minute, 8)

	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"service": "watermelon-relaypulse",
			"time":    time.Now().UTC(),
		})
	})

	mux.HandleFunc("POST /api/probe/models", func(w http.ResponseWriter, r *http.Request) {
		ip := clientIP(r)
		if !probeLimiter.Allow(ip) {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded, try again shortly"})
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 32*1024)
		var req struct {
			BaseURL string `json:"baseUrl"`
			APIKey  string `json:"apiKey"`
			Format  string `json:"format"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON"})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
		defer cancel()
		models, root, err := audit.FetchModels(ctx, req.BaseURL, req.APIKey, req.Format)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"baseUrl": root,
			"models":  models,
		})
	})

	mux.HandleFunc("POST /api/audit", func(w http.ResponseWriter, r *http.Request) {
		ip := clientIP(r)
		if !auditLimiter.Allow(ip) {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "audit rate limit reached (max 10 per 15 min)"})
			return
		}
		if !auditLimiter.AcquireSlot() {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "server busy with concurrent audits, retry in a few seconds"})
			return
		}
		defer auditLimiter.ReleaseSlot()

		r.Body = http.MaxBytesReader(w, r.Body, 32*1024)
		var req audit.AuditRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON"})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Minute)
		defer cancel()
		report, err := audit.Run(ctx, req, nil)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := db.Save(*report); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, report)
	})

	mux.HandleFunc("POST /api/audit/stream", func(w http.ResponseWriter, r *http.Request) {
		ip := clientIP(r)
		if !auditLimiter.Allow(ip) {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "audit rate limit reached (max 10 per 15 min)"})
			return
		}
		if !auditLimiter.AcquireSlot() {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "server busy with concurrent audits, retry in a few seconds"})
			return
		}
		defer auditLimiter.ReleaseSlot()

		r.Body = http.MaxBytesReader(w, r.Body, 32*1024)
		var req audit.AuditRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON"})
			return
		}

		flusher, ok := w.(http.Flusher)
		if !ok {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "streaming unsupported"})
			return
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("X-Accel-Buffering", "no")

		sendSSE := func(ev audit.ProgressEvent) {
			b, _ := json.Marshal(ev)
			_, _ = fmt.Fprintf(w, "data: %s\n\n", b)
			flusher.Flush()
		}

		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Minute)
		defer cancel()

		report, err := audit.Run(ctx, req, func(ev audit.ProgressEvent) {
			if ev.Type != "done" {
				sendSSE(ev)
			}
		})
		if err != nil {
			sendSSE(audit.ProgressEvent{Type: "error", Error: err.Error(), Message: err.Error()})
			return
		}
		if report.Verdict != audit.VerdictInvalidKey && report.Verdict != audit.VerdictQuotaExhausted {
			if err := db.Save(*report); err != nil {
				sendSSE(audit.ProgressEvent{Type: "error", Error: err.Error(), Message: err.Error()})
				return
			}
		}
		doneMsg := "Audit complete and saved to reputation DB"
		if report.Verdict == audit.VerdictInvalidKey || report.Verdict == audit.VerdictQuotaExhausted {
			doneMsg = "Перевірку зупинено: ключ недійсний або вичерпано квоту (у довідник не збережено)"
		} else if report.Verdict == audit.VerdictUnverified {
			doneMsg = "Перевірку не завершено через 429/таймаут (оцінку не зараховано)"
		}
		sendSSE(audit.ProgressEvent{
			Type:    "done",
			Step:    len(report.Checks),
			Total:   len(report.Checks),
			Model:   report.Model,
			Message: doneMsg,
			Report:  report,
		})
	})

	mux.HandleFunc("POST /api/audit/batch/stream", func(w http.ResponseWriter, r *http.Request) {
		ip := clientIP(r)
		if !auditLimiter.Allow(ip) {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "audit rate limit reached (max 10 per 15 min)"})
			return
		}
		if !auditLimiter.AcquireSlot() {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "server busy with concurrent audits, retry in a few seconds"})
			return
		}
		defer auditLimiter.ReleaseSlot()

		r.Body = http.MaxBytesReader(w, r.Body, 64*1024)
		var req audit.AuditRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON"})
			return
		}

		flusher, ok := w.(http.Flusher)
		if !ok {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "streaming unsupported"})
			return
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("X-Accel-Buffering", "no")

		sendSSE := func(ev audit.ProgressEvent) {
			b, _ := json.Marshal(ev)
			_, _ = fmt.Fprintf(w, "data: %s\n\n", b)
			flusher.Flush()
		}

		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Minute)
		defer cancel()

		reports, err := audit.RunBatch(ctx, req, func(ev audit.ProgressEvent) {
			if ev.Type == "model_done" && ev.Report != nil {
				if ev.Report.Verdict != audit.VerdictInvalidKey && ev.Report.Verdict != audit.VerdictQuotaExhausted {
					_ = db.Save(*ev.Report)
				}
			}
			sendSSE(ev)
		})
		if err != nil {
			sendSSE(audit.ProgressEvent{Type: "error", Error: err.Error(), Message: err.Error()})
			return
		}
		sendSSE(audit.ProgressEvent{
			Type:       "batch_done",
			BatchTotal: len(reports),
			Message:    fmt.Sprintf("Завершено перевірку %d моделей", len(reports)),
			Reports:    reports,
		})
	})

	mux.HandleFunc("GET /api/providers", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query().Get("q")
		verdict := r.URL.Query().Get("verdict")
		sortBy := r.URL.Query().Get("sort")
		writeJSON(w, http.StatusOK, db.Search(q, verdict, sortBy))
	})

	mux.HandleFunc("GET /api/providers/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		rep, ok := db.Get(id)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "report not found"})
			return
		}
		writeJSON(w, http.StatusOK, rep)
	})

	mux.HandleFunc("DELETE /api/providers/{id}", func(w http.ResponseWriter, r *http.Request) {
		if adminKey != "" && r.Header.Get("X-Admin-Key") != adminKey {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "delete requires X-Admin-Key in public mode"})
			return
		}
		id := r.PathValue("id")
		deleted, err := db.Delete(id)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if !deleted {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "report not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
	})

	mux.HandleFunc("GET /api/providers/{id}/export", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		rep, ok := db.Get(id)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "report not found"})
			return
		}
		if strings.EqualFold(r.URL.Query().Get("format"), "json") {
			w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%s-audit.json", rep.Domain))
			writeJSON(w, http.StatusOK, rep)
			return
		}
		md := audit.RenderMarkdown(rep)
		w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%s-audit.md", rep.Domain))
		_, _ = w.Write([]byte(md))
	})

	distFS, err := fs.Sub(webFS, "web/dist")
	if err != nil {
		log.Fatalf("embed sub: %v", err)
	}
	fileServer := http.FileServer(http.FS(distFS))

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}
		clean := strings.TrimPrefix(filepath.Clean(r.URL.Path), "/")
		if clean == "" || clean == "." || clean == "index.html" {
			indexBytes, err := fs.ReadFile(distFS, "index.html")
			if err != nil {
				http.Error(w, "UI not built", http.StatusInternalServerError)
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
			w.Header().Set("CDN-Cache-Control", "no-store")
			_, _ = w.Write(indexBytes)
			return
		}
		if _, err := fs.Stat(distFS, clean); err == nil {
			if strings.HasPrefix(clean, "assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
			fileServer.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(clean, "assets/") {
			w.Header().Set("Cache-Control", "no-store")
			http.NotFound(w, r)
			return
		}
		indexBytes, err := fs.ReadFile(distFS, "index.html")
		if err != nil {
			http.Error(w, "UI not built", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
		w.Header().Set("CDN-Cache-Control", "no-store")
		_, _ = w.Write(indexBytes)
	})

	handler := securityHeadersMiddleware(gzipMiddleware(mux))

	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	log.Printf("WaterMelon RelayPulse listening on %s (db=%s)", *addr, *dbPath)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server: %v", err)
	}
}

func clientIP(r *http.Request) string {
	if cf := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cf != "" {
		return cf
	}
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		if len(parts) > 0 {
			return strings.TrimSpace(parts[0])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

func securityHeadersMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}

type gzipResponseWriter struct {
	http.ResponseWriter
	Writer io.Writer
}

func (w gzipResponseWriter) WriteHeader(statusCode int) {
	w.Header().Del("Content-Length")
	w.Header().Del("Accept-Ranges")
	w.ResponseWriter.WriteHeader(statusCode)
}

func (w gzipResponseWriter) Write(b []byte) (int, error) {
	w.Header().Del("Content-Length")
	w.Header().Del("Accept-Ranges")
	return w.Writer.Write(b)
}

func gzipMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/stream") || !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		gz, err := gzip.NewWriterLevel(w, gzip.BestSpeed)
		if err != nil {
			next.ServeHTTP(w, r)
			return
		}
		defer gz.Close()
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Add("Vary", "Accept-Encoding")
		next.ServeHTTP(gzipResponseWriter{ResponseWriter: w, Writer: gz}, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
