package corpus

import (
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// TestImportFence keeps the corpus small and TinyGo-safe: none of these may appear anywhere in its dependencies.
func TestImportFence(t *testing.T) {
	if _, err := exec.LookPath("go"); err != nil {
		t.Skip("go not on PATH")
	}
	out, err := exec.CommandContext(t.Context(), "go", "list", "-deps", ".").Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	ban := map[string]bool{"encoding/json": true, "reflect": true, "fmt": true, "regexp": true, "syscall/js": true}
	for p := range strings.FieldsSeq(string(out)) {
		if ban[p] {
			t.Errorf("corpus depends on %s", p)
		}
	}
}

func TestSchemaIsSound(t *testing.T) {
	if err := Schema.Check(); err != nil {
		t.Fatal(err)
	}
}

func names(signs []Sign) []string {
	var out []string
	for _, s := range signs {
		out = append(out, s.Name)
	}
	return out
}

func TestSigns(t *testing.T) {
	if len(Signs) != 30 {
		t.Fatalf("want 30 signs, got %d", len(Signs))
	}
	seen := map[string]bool{}
	var hue, motion []Sign
	for _, s := range Signs {
		if seen[s.Name] || s.Meaning == "" {
			t.Errorf("sign %q repeats or has no meaning", s.Name)
		}
		seen[s.Name] = true
		if s.Hue {
			hue = append(hue, s)
		}
		if s.Motion {
			motion = append(motion, s)
		}
		if (s.Kind == "status") != s.Hue {
			t.Errorf("hue means status only: %s", s.Name)
		}
	}
	if got := SignNames("form"); !slices.Equal(got, []string{"Thing", "Store", "When"}) {
		t.Errorf("forms: %v", got)
	}
	if got := names(hue); !slices.Equal(got, []string{"ok", "pending", "failed", "expired"}) {
		t.Errorf("hue: %v", got)
	}
	if got := names(motion); !slices.Equal(got, []string{"cause", "flow", "wish", "event", "loop"}) {
		t.Errorf("motion: %v", got)
	}
	if len(Rules) != 9 {
		t.Errorf("the 9 rule names are frozen, got %d", len(Rules))
	}
}
