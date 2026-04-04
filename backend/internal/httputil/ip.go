package httputil

import (
	"net/http"
	"strings"
)

func GetClientIP(r *http.Request) string {
	// Check for proxy headers
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[0])
	}
	if xrip := r.Header.Get("X-Real-IP"); xrip != "" {
		return xrip
	}
	// Fall back to direct remote address
	ip := r.RemoteAddr
	if idx := strings.LastIndex(ip, ":"); idx != -1 {
		ip = ip[:idx]
	}
	return ip
}

func IsLikelyPrefetchRequest(r *http.Request) bool {
	ua := strings.ToLower(r.UserAgent())
	if strings.Contains(ua, "googleimageproxy") || strings.Contains(ua, "gmailimageproxy") {
		return true
	}

	via := strings.ToLower(r.Header.Get("Via"))
	if via != "" && strings.Contains(via, "google") {
		return true
	}

	return false
}
