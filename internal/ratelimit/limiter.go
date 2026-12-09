package ratelimit

import (
	"sync"
	"time"
)

// Limiter enforces per-IP sliding-window limits and bounds concurrent audits.
type Limiter struct {
	mu      sync.Mutex
	window  time.Duration
	maxHits int
	hits    map[string][]time.Time
	sem     chan struct{}
}

// New creates a rate limiter allowing maxHits per window per IP and maxConcurrent active jobs.
func New(maxHits int, window time.Duration, maxConcurrent int) *Limiter {
	if maxConcurrent < 1 {
		maxConcurrent = 1
	}
	return &Limiter{
		window:  window,
		maxHits: maxHits,
		hits:    make(map[string][]time.Time),
		sem:     make(chan struct{}, maxConcurrent),
	}
}

// Allow records an attempt from key and returns true if within the rate window.
func (l *Limiter) Allow(key string) bool {
	now := time.Now()
	cutoff := now.Add(-l.window)

	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.hits) > 2000 {
		for k, times := range l.hits {
			if len(times) == 0 || times[len(times)-1].Before(cutoff) {
				delete(l.hits, k)
			}
		}
	}

	prev := l.hits[key]
	kept := prev[:0]
	for _, t := range prev {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= l.maxHits {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, now)
	return true
}

// AcquireSlot tries to claim a concurrency slot without blocking for long.
func (l *Limiter) AcquireSlot() bool {
	select {
	case l.sem <- struct{}{}:
		return true
	default:
		return false
	}
}

// ReleaseSlot frees a concurrency slot.
func (l *Limiter) ReleaseSlot() {
	select {
	case <-l.sem:
	default:
	}
}
