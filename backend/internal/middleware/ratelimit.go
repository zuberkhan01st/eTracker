package middleware

import (
	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"net/http"
	"sync"
	"time"
)

type visitor struct {
	lastSeen time.Time
	requests int
}

type RateLimiter struct {
	visitors map[string]*visitor
	mu       sync.RWMutex // Protects concurrent map access
	rate     int          // Requests per window
	window   time.Duration
}

func NewRateLimiter(rate int, window time.Duration) *RateLimiter {
	rl := &RateLimiter{
		visitors: make(map[string]*visitor),
		rate:     rate,
		window:   window,
	}

	// Clean up old visitors every minute
	go rl.cleanup()

	return rl
}

func (rl *RateLimiter) cleanup() {
	ticker := time.NewTicker(time.Minute)
	for range ticker.C {
		rl.mu.Lock()
		for ip, v := range rl.visitors {
			if time.Since(v.lastSeen) > rl.window {
				delete(rl.visitors, ip)
			}
		}
		rl.mu.Unlock()
	}
}

func (rl *RateLimiter) Limit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip := httputil.GetClientIP(r) // Reuse function from track.go

		rl.mu.Lock()
		v, exists := rl.visitors[ip]
		if !exists {
			v = &visitor{requests: 1, lastSeen: time.Now()}
			rl.visitors[ip] = v
		} else {
			if time.Since(v.lastSeen) > rl.window {
				v.requests = 1
				v.lastSeen = time.Now()
			} else if v.requests >= rl.rate {
				rl.mu.Unlock()
				http.Error(w, "Rate limit exceeded", http.StatusTooManyRequests)
				return
			} else {
				v.requests++
			}
		}
		rl.mu.Unlock()

		next.ServeHTTP(w, r)
	})
}
