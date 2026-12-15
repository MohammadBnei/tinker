package tick

import (
	"os/exec"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

func TestSchemaChecks(t *testing.T) {
	if err := Schema.Check(); err != nil {
		t.Fatal(err)
	}
	if len(Schema.Nodes) != 10 || len(Schema.Edges) != 3 {
		t.Fatalf("want 10 node kinds and 3 edge kinds, got %d and %d", len(Schema.Nodes), len(Schema.Edges))
	}
}

// TestEdgeKindEndpoints builds one valid edge of each kind and refuses the wrong endpoint kinds.
func TestEdgeKindEndpoints(t *testing.T) {
	kinds := map[string]string{"src": KindSource, "thing": KindThing, "state": KindState, "btn": KindButton, "clock": KindClock, "q": KindQueue}
	var nodes []graph.Node
	for id, k := range kinds {
		nodes = append(nodes, graph.Node{ID: id, Kind: k, Attrs: map[string]string{AttrOrd: "0", AttrLabel: id, AttrX: "0", AttrZ: "0"}})
	}
	cases := []struct {
		name string
		e    graph.Edge
		ok   bool
	}{
		{"flow", graph.Edge{Kind: EdgeFlow, A: "src", B: "q"}, true},
		{"cause", graph.Edge{Kind: EdgeCause, A: "btn", B: "state"}, true},
		{"wish", graph.Edge{Kind: EdgeWish, A: "thing", B: "btn"}, true},
		{"flow into source", graph.Edge{Kind: EdgeFlow, A: "q", B: "src"}, false},
		{"cause into button", graph.Edge{Kind: EdgeCause, A: "state", B: "btn"}, false},
		{"cause into clock", graph.Edge{Kind: EdgeCause, A: "state", B: "clock"}, false},
		{"wish from source", graph.Edge{Kind: EdgeWish, A: "src", B: "btn"}, false},
		{"wish from state", graph.Edge{Kind: EdgeWish, A: "state", B: "btn"}, false},
	}
	for _, c := range cases {
		_, err := graph.New(Schema, nodes, []graph.Edge{c.e})
		if (err == nil) != c.ok {
			t.Errorf("%s: ok=%v, err=%v", c.name, c.ok, err)
		}
	}
}

// TestImportFence keeps the core, the present view and its theme TinyGo-safe: none of these may appear anywhere in
// their dependencies. The codecs v5json and themejson are left out, by exact path.
func TestImportFence(t *testing.T) {
	if _, err := exec.LookPath("go"); err != nil {
		t.Skip("go not on PATH")
	}
	all, err := exec.CommandContext(t.Context(), "go", "list", "./...").Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	mod, err := exec.CommandContext(t.Context(), "go", "list", "-m").Output()
	if err != nil {
		t.Fatalf("go list -m: %v", err)
	}
	root := strings.TrimSpace(string(mod))
	codec := map[string]bool{root + "/tick/v5json": true, root + "/tick/present/theme/themejson": true}
	args := []string{"list", "-deps"}
	for p := range strings.FieldsSeq(string(all)) {
		if !codec[p] {
			args = append(args, p)
		}
	}
	out, err := exec.CommandContext(t.Context(), "go", args...).Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	ban := map[string]bool{"encoding/json": true, "reflect": true, "fmt": true, "regexp": true, "syscall/js": true}
	for p := range strings.FieldsSeq(string(out)) {
		if ban[p] {
			t.Errorf("the tick packages depend on %s", p)
		}
	}
}
