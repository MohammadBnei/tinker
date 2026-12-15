package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestSite(t *testing.T) {
	root := fstest.MapFS{
		"items.html":           {Data: []byte("<html>")},
		"items-abcd1234.js":    {Data: []byte("js")},
		"tinker-abcd1234.wasm": {Data: []byte("\x00asm")},
		"cat-abcd1234.glb":     {Data: []byte("glb")},
		"sub/x.html":           {Data: []byte("x")},
	}
	const imm = "public, max-age=31536000, immutable"
	for _, c := range []struct {
		path, cache, ctype string
		code               int
	}{
		{"/", "private, no-cache", "text/html", 200},
		{"/items.html", "private, no-cache", "text/html", 200},
		{"/items-abcd1234.js", imm, "javascript", 200},
		{"/tinker-abcd1234.wasm", imm, "application/wasm", 200},
		{"/cat-abcd1234.glb", imm, "model/gltf-binary", 200},
		{"/nope", "", "", 404},
		{"/sub/", "", "", 404},
	} {
		w := httptest.NewRecorder()
		handler(root).ServeHTTP(w, httptest.NewRequestWithContext(t.Context(), http.MethodGet, c.path, nil))
		h := w.Header()
		if w.Code != c.code {
			t.Errorf("%s: status %d, want %d", c.path, w.Code, c.code)
		}
		if h.Get("Content-Security-Policy") != csp || h.Get("X-Content-Type-Options") != "nosniff" || h.Get("Referrer-Policy") != "no-referrer" {
			t.Errorf("%s: security headers missing: %v", c.path, h)
		}
		if c.code == http.StatusOK {
			if h.Get("Cache-Control") != c.cache {
				t.Errorf("%s: Cache-Control %q, want %q", c.path, h.Get("Cache-Control"), c.cache)
			}
			if got := h.Get("Content-Type"); !strings.Contains(got, c.ctype) {
				t.Errorf("%s: Content-Type %q, want %q", c.path, got, c.ctype)
			}
		}
	}
}
