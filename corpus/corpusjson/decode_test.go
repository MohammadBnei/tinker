package corpusjson

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/corpus"
)

// codes are Decode's shape faults and Validate's, as sorted code@at strings.
func codes(b []byte) []string {
	c, faults := Decode(b)
	faults = append(faults, corpus.Validate(c)...)
	out := []string{}
	for _, f := range faults {
		out = append(out, f.Code+"@"+f.At)
	}
	slices.Sort(out)
	return out
}

// TestCases runs the table the TypeScript validator reads too (corpus.test.ts): both engines meet the same codes.
func TestCases(t *testing.T) {
	b, err := os.ReadFile("../testdata/cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var rows []struct {
		Name  string          `json:"name"`
		Input json.RawMessage `json:"input"`
		Codes []string        `json:"codes"`
	}
	if err := json.Unmarshal(b, &rows); err != nil {
		t.Fatal(err)
	}
	if len(rows) < 50 {
		t.Fatalf("only %d cases", len(rows))
	}
	for _, r := range rows {
		if got := codes(r.Input); !slices.Equal(got, r.Codes) {
			t.Errorf("%s: got %v, want %v", r.Name, got, r.Codes)
		}
	}
}

var expectedSigns = map[string]string{
	"deploy-pipeline": "Thing Store When Zone Block cause flow wish event state history key capacity duration period clears port loop ok pending live",
	"alertmanager":    "Thing Store When Zone Block cause flow wish history key groupBy capacity duration period port loop pending failed live",
	"crashloop":       "Thing Store When Zone Block cause flow event state history duration period reason clears port loop failed live recorded",
	"word-family":     "Thing Zone related",
}

var expectedLeaks = map[string]string{
	"deploy-pipeline": "cause flow wish event loop ok pending",
	"alertmanager":    "cause flow wish loop pending failed",
	"crashloop":       "cause flow event loop failed",
	"word-family":     "",
}

// TestCorpora: the four systems validate clean, build as graphs over Schema, and use the pinned signs.
func TestCorpora(t *testing.T) {
	files, _ := filepath.Glob("../*.json")
	if len(files) != 4 {
		t.Fatalf("the folder holds exactly the four systems, got %v", files)
	}
	used := map[string]bool{}
	for _, f := range files {
		name := strings.TrimSuffix(filepath.Base(f), ".json")
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		c, faults := Decode(b)
		faults = append(faults, corpus.Validate(c)...)
		if len(faults) != 0 || c.Name != name {
			t.Errorf("%s: %v (name %q)", name, faults, c.Name)
		}
		if _, err := corpus.Graph(c); err != nil {
			t.Errorf("%s as a graph: %v", name, err)
		}
		signs := corpus.SignsOf(c)
		if got := strings.Join(signs, " "); got != expectedSigns[name] {
			t.Errorf("%s signs: %s", name, got)
		}
		if got := strings.Join(corpus.LeaksOf(c), " "); got != expectedLeaks[name] {
			t.Errorf("%s leaks: %s", name, got)
		}
		for _, s := range signs {
			used[s] = true
		}
	}
	var unused []string
	for _, s := range corpus.Signs {
		if !used[s.Name] {
			unused = append(unused, s.Name)
		}
	}
	if got := strings.Join(unused, " "); got != "expired simulated derived absent" {
		t.Errorf("unused signs: %s", got)
	}
}
