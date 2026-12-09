package main

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGzipMiddlewareStripsContentLengthAndSkipsStreams(t *testing.T) {
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/stream") {
			if _, ok := w.(http.Flusher); !ok {
				t.Fatalf("expected http.Flusher on %s", r.URL.Path)
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("data: ok\n\n"))
			return
		}
		w.Header().Set("Content-Length", "99999")
		w.Header().Set("Accept-Ranges", "bytes")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(strings.Repeat("hello world ", 50)))
	})

	h := gzipMiddleware(inner)

	// Static/normal asset with gzip must strip uncompressed Content-Length
	req := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip Content-Encoding")
	}
	if rec.Header().Get("Content-Length") != "" {
		t.Fatalf("expected Content-Length stripped, got %q", rec.Header().Get("Content-Length"))
	}
	gr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatalf("invalid gzip body: %v", err)
	}
	body, _ := io.ReadAll(gr)
	if !strings.Contains(string(body), "hello world") {
		t.Fatalf("unexpected decoded body")
	}

	// Stream routes must bypass gzip and preserve http.Flusher
	for _, p := range []string{"/api/audit/stream", "/api/audit/batch/stream"} {
		sreq := httptest.NewRequest(http.MethodPost, p, nil)
		sreq.Header.Set("Accept-Encoding", "gzip")
		srec := httptest.NewRecorder()
		h.ServeHTTP(srec, sreq)
		if srec.Header().Get("Content-Encoding") != "" {
			t.Fatalf("expected no gzip on %s", p)
		}
	}
}
