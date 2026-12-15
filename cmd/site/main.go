// Command site serves the built tinker page (bun's dist/, embedded) on :8080.
// TLS ends at Traefik; this only serves static files. bun build writes a flat
// dist/: items.html plus hashed items-<h>.js, tinker-<h>.wasm and <name>-<h>.glb.
package main

import (
	"io/fs"
	"log"
	"net/http"
	"regexp"
	"strings"
	"time"
)

// hashed matches bun's content-hashed names; they cache for a year. The html gets
// "private, no-cache" (Cloudflare rewrites a bare no-cache to max-age=14400, which
// would serve a stale items.html pointing at a deleted hashed file).
var hashed = regexp.MustCompile(`-[a-z0-9]{8}\.(js|wasm|glb)$`)

// 'wasm-unsafe-eval' for WebAssembly; blob: for the glb textures three.js decodes.
// 'unsafe-eval': ngraph.forcelayout builds its physics with new Function(), and
// without it the page never leaves its loading state (tested in headless Chrome).
// Drop it if the layout stops generating code.
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

// handler serves root; "/" is items.html. Everything else is an exact file or 404.
func handler(root fs.FS) http.Handler {
	files := http.FileServerFS(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", csp)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		p := r.URL.Path
		if p == "/" {
			p = "/items.html"
		}
		if strings.HasSuffix(p, "/") { // no directory listings
			http.NotFound(w, r)
			return
		}
		if hashed.MatchString(p) {
			h.Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			h.Set("Cache-Control", "private, no-cache")
		}
		// Set explicitly: the distroless image has no OS mime table.
		switch {
		case strings.HasSuffix(p, ".wasm"):
			h.Set("Content-Type", "application/wasm")
		case strings.HasSuffix(p, ".glb"):
			h.Set("Content-Type", "model/gltf-binary")
		}
		r2 := *r
		u := *r.URL
		u.Path = p
		r2.URL = &u
		files.ServeHTTP(w, &r2)
	})
}

func main() {
	root, err := fs.Sub(dist, "dist")
	if err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{Addr: ":8080", Handler: handler(root), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
