package tick

import (
	"os/exec"
	"strings"
	"testing"
)

func TestSchemaChecks(t *testing.T) {
	if err := Schema.Check(); err != nil {
		t.Fatal(err)
	}
	if len(Schema.Nodes) != 10 || len(Schema.Edges) != 3 {
		t.Fatalf("want 10 node kinds and 3 edge kinds, got %d and %d", len(Schema.Nodes), len(Schema.Edges))
	}
}

// TestImportFence keeps the core small and TinyGo-safe: none of these may appear anywhere in its dependencies.
func TestImportFence(t *testing.T) {
	out, err := exec.Command("go", "list", "-deps", ".").Output()
	if err != nil {
		t.Skipf("go list unavailable: %v", err)
	}
	ban := map[string]bool{"encoding/json": true, "reflect": true, "fmt": true, "regexp": true, "syscall/js": true}
	for _, p := range strings.Fields(string(out)) {
		if ban[p] {
			t.Errorf("tick depends on %s", p)
		}
	}
}
