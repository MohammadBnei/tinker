package theme

import (
	"os/exec"
	"strings"
	"testing"
)

// TestImportFence keeps the core small and TinyGo-safe: none of these may appear anywhere in its dependencies.
func TestImportFence(t *testing.T) {
	if _, err := exec.LookPath("go"); err != nil {
		t.Skip("go not on PATH")
	}
	out, err := exec.Command("go", "list", "-deps", ".").Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	ban := map[string]bool{"encoding/json": true, "reflect": true, "fmt": true, "regexp": true, "syscall/js": true}
	for _, p := range strings.Fields(string(out)) {
		if ban[p] {
			t.Errorf("theme depends on %s", p)
		}
	}
}
