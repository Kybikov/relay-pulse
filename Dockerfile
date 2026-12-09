FROM node:22-alpine AS frontend
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM golang:1.24-alpine AS backend
WORKDIR /app
COPY go.mod ./
COPY main.go ./
COPY internal ./internal
COPY --from=frontend /app/web/dist ./web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /relay-checker .

FROM alpine:3.21
RUN apk add --no-cache ca-certificates wget \
  && addgroup -S app && adduser -S app -G app \
  && mkdir -p /data && chown -R app:app /data
USER app
WORKDIR /data
COPY --from=backend /relay-checker /usr/local/bin/relay-checker
EXPOSE 8090
ENV PORT=8090
ENV RELAY_CHECKER_DB=/data/reputation_db.json
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8090/api/health || exit 1
ENTRYPOINT ["/usr/local/bin/relay-checker"]
