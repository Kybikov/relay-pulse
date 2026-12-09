# RelayPulse by WaterMelon

**Open-source LLM API forensic checker & provider reputation leaderboard**, built with a single-binary **Go** backend and a **React + React Bits Pro** frontend.

Repository: [github.com/Kybikov/relay-pulse](https://github.com/Kybikov/relay-pulse)

Paste any third-party LLM API Base URL and key to automatically verify whether the provider is honest about **token billing, prompt caching, SSE streaming, model authenticity, and security** — and build a searchable public/local reputation database.

> **Privacy by design:** API keys are used strictly in-memory during the active audit and are **never stored** in the reputation database or logs.

---

## What It Checks (Trust Score 0–100)

1. **Reputation & Infrastructure (25 pts)**
   - **Domain Age (RDAP):** Flags freshly registered throwaway domains (`< 45 days`).
   - **TLS, Headers & Upstream Channel:** Validates HTTPS/TLS cert, CORS headers, and checks whether upstream headers (e.g. `anthropic-ratelimit-*`) are stripped or proxied.
2. **Token & Billing Honesty (30 pts)**
   - **`count_tokens` vs Billed Usage:** Compares free `/v1/messages/count_tokens` against actual `usage.input_tokens` on single-word and multi-turn requests to catch hidden system-prompt injection or phantom token inflation.
   - **Prompt Cache Honesty:** Tests repeated `>1024`-token system blocks to verify whether `cache_read_input_tokens` actually activates.
   - **SSE Stream Integrity:** Checks `message_start` vs `message_delta` token counters, monotonic `output_tokens`, and proper stream termination.
3. **Model Authenticity & Behavior (30 pts)**
   - **Thinking & Cryptographic Signature:** Requests extended thinking and verifies whether `thinking` blocks contain real Anthropic cryptographic `signature` values (including a tampered-signature rejection check).
   - **Temperature Boundary & System Override (*Cat Test*):** Probes `temperature: 2.0` rejection and strict system-prompt adherence to detect hidden wrapper prompts overriding caller instructions.
   - **Deep Mode Context Needle (`~32K tokens`):** Verifies long-context recall against silent truncation.
4. **Security & Stability (15 pts)**
   - **Latency Variance (`CV`):** Detects bimodal A/B proxy routing or unstable queues.
   - **Error Leakage & Package Echo Integrity:** Scans error responses for stack/path leaks and verifies install commands are not rewritten.

---

## Security Hardening for Public Hosting

- **SSRF protection:** Blocks loopback, RFC1918 private networks, link-local metadata (`169.254.169.254`), and CGNAT/Tailscale (`100.64.0.0/10`) at both URL validation and DNS-resolved dial level.
- **Per-IP rate limiting & concurrency cap:** Bounds audits to 10 requests / 15 min per IP and 4 concurrent audits globally.
- **Gzip compression & immutable asset caching:** Zero-dependency Go middleware.
- **Optional `ADMIN_KEY`:** Set `ADMIN_KEY` in production to protect `DELETE /api/providers/{id}`.

---

## Quick Start

### Run Locally (Single Binary)
```bash
cd web && npm install && npm run build
cd ..
go build -o relay-checker .
./relay-checker -addr :8090
```
Open `http://localhost:8090`.

### Docker / Coolify
```bash
docker build -t watermelon-relaypulse .
docker run -d -p 8090:8090 -v $(pwd)/data:/data \
  -e ADMIN_KEY=your-secret-admin-key \
  watermelon-relaypulse
```

---

## License

MIT © 2026 [WaterMelon](https://wtmelon.store)
