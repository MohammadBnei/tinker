package graph

import (
	"bytes"
	"errors"
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// toy is a small non-lexical schema covering what v0.1.0 promises: a junction, a symmetric kind, an acyclic kind
// with MaxIn, trust and evidence.
func toy() Schema {
	return Schema{
		Name: "toy",
		Nodes: []NodeKind{
			{Name: "room"},
			{Name: "door", Junction: true},
		},
		Edges: []EdgeKind{
			{Name: "opens", A: []string{"door"}, B: []string{"room"}, MaxIn: 2},
			{Name: "beside", A: []string{"room"}, B: []string{"room"}, Symmetric: true, Trust: []string{Checked, Unchecked}},
			{Name: "inside", A: []string{"room"}, B: []string{"room"}, Acyclic: true, MaxIn: 1},
		},
		Evidence: []string{"plan"},
	}
}

func toyNodes() []Node {
	return []Node{
		{ID: "hall", Kind: "room", Attrs: map[string]string{"x": "0", "z": "0"}},
		{ID: "attic", Kind: "room"},
		{ID: "cellar", Kind: "room"},
		{ID: "d1", Kind: "door"},
	}
}

func toyEdges() []Edge {
	return []Edge{
		{Kind: "opens", A: "d1", B: "hall"},
		{Kind: "opens", A: "d1", B: "cellar"},
		{Kind: "beside", A: "hall", B: "attic", Trust: Checked, Evidence: []Evidence{{Kind: "plan", Ref: "p1", Say: "on the plan"}}},
		{Kind: "inside", A: "hall", B: "attic"},
	}
}

func codes(err error) []string {
	var out []string
	var j interface{ Unwrap() []error }
	if errors.As(err, &j) {
		for _, e := range j.Unwrap() {
			var f *Fault
			if errors.As(e, &f) {
				out = append(out, f.Code)
			}
		}
	}
	return out
}

func TestToyBuildsWalksAndMarshals(t *testing.T) {
	g, err := New(toy(), toyNodes(), toyEdges())
	if err != nil {
		t.Fatal(err)
	}
	// The door is a junction: hall reaches cellar through it at 1 hop, and attic beside it at 1.
	want := []Reach{{"hall", 0, ""}, {"d1", 0, "hall"}, {"attic", 1, "hall"}, {"cellar", 1, "d1"}}
	if got := Walk(g, "hall", 5, nil); !slices.Equal(got, want) {
		t.Fatalf("walk: got %v want %v", got, want)
	}
	if p := Path(Walk(g, "hall", 5, nil), "cellar"); !slices.Equal(p, []string{"hall", "d1", "cellar"}) {
		t.Fatalf("path: %v", p)
	}
	a, _ := g.MarshalJSON()
	shuffled := toyEdges()
	slices.Reverse(shuffled)
	shuffled[1].A, shuffled[1].B = shuffled[1].B, shuffled[1].A // a symmetric edge given the other way round
	g2, err := New(toy(), toyNodes(), shuffled)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := g2.MarshalJSON()
	if !bytes.Equal(a, b) {
		t.Fatalf("canonical JSON differs:\n%s\n%s", a, b)
	}
}

func TestToyFaults(t *testing.T) {
	cases := []struct {
		name string
		add  []Edge
		want string
	}{
		{"dup-edge on a symmetric kind, ends swapped", []Edge{{Kind: "beside", A: "attic", B: "hall", Trust: Checked}}, CodeDupEdge},
		{"acyclic loop", []Edge{{Kind: "inside", A: "attic", B: "cellar"}, {Kind: "inside", A: "cellar", B: "hall"}}, CodeCycle},
		{"max-in", []Edge{{Kind: "inside", A: "cellar", B: "attic"}}, CodeMaxIn},
	}
	t.Run("empty node id", func(t *testing.T) {
		_, err := New(toy(), append(toyNodes(), Node{ID: "", Kind: "room"}), toyEdges())
		if !slices.Contains(codes(err), CodeEmptyID) {
			t.Fatalf("want %s, got %v", CodeEmptyID, err)
		}
	})
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := New(toy(), toyNodes(), append(toyEdges(), c.add...))
			if !slices.Contains(codes(err), c.want) {
				t.Fatalf("want %s, got %v", c.want, err)
			}
		})
	}
}

func TestNewReportsSchemaFaultsFirst(t *testing.T) {
	s := toy()
	s.Edges = append(s.Edges, EdgeKind{Name: "bad", A: []string{"room"}, B: []string{"room"}, Symmetric: true, Acyclic: true})
	_, err := New(s, toyNodes(), append(toyEdges(), Edge{Kind: "nope", A: "hall", B: "attic"}))
	if got := codes(err); !slices.Equal(got, []string{CodeSchema}) {
		t.Fatalf("want only the schema fault, got %v", got)
	}
}

// TestNoSyscallJS keeps the core buildable by native hosts and TinyGo alike: it never imports syscall/js.
func TestNoSyscallJS(t *testing.T) {
	if _, err := exec.LookPath("go"); err != nil {
		t.Skip("go not on PATH")
	}
	out, err := exec.CommandContext(t.Context(), "go", "list", "-deps", ".").Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	for p := range strings.FieldsSeq(string(out)) {
		if p == "syscall/js" {
			t.Fatal("graph depends on syscall/js")
		}
	}
}
