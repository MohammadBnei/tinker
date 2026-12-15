package graph

import (
	"errors"
	"reflect"
	"testing"
)

func okSchema() Schema {
	return Schema{
		Name:     "ok",
		Nodes:    []NodeKind{{Name: "page"}, {Name: "tag", Junction: true}},
		Edges:    []EdgeKind{{Name: "links", A: []string{"page"}, B: []string{"page", "tag"}, Acyclic: true, MaxIn: 3, Trust: []string{Checked, Unchecked}}, {Name: "near", A: []string{"page"}, B: []string{"page"}, Symmetric: true}},
		Evidence: []string{"url", "note"},
	}
}

// faults flattens a Check error into "code@at" strings.
func checkFaults(t *testing.T, err error) []string {
	t.Helper()
	var out []string
	if err == nil {
		return out
	}
	u, ok := err.(interface{ Unwrap() []error })
	if !ok {
		t.Fatalf("not a joined error: %T", err)
	}
	for _, e := range u.Unwrap() {
		var f *Fault
		if !errors.As(e, &f) {
			t.Fatalf("not a *Fault: %v", e)
		}
		out = append(out, f.Code+"@"+f.At)
	}
	return out
}

func TestCheckValid(t *testing.T) {
	if err := okSchema().Check(); err != nil {
		t.Fatal(err)
	}
}

func TestCheckFaults(t *testing.T) {
	cases := []struct {
		name string
		mod  func(*Schema)
		want []string
	}{
		{"empty node kind", func(s *Schema) { s.Nodes = append(s.Nodes, NodeKind{}) }, []string{"schema@"}},
		{"dup node kind", func(s *Schema) { s.Nodes = append(s.Nodes, NodeKind{Name: "page"}) }, []string{"schema@page"}},
		{"empty edge kind", func(s *Schema) { s.Edges = append(s.Edges, EdgeKind{A: []string{"page"}, B: []string{"page"}}) }, []string{"schema@"}},
		{"dup edge kind", func(s *Schema) {
			s.Edges = append(s.Edges, EdgeKind{Name: "links", A: []string{"page"}, B: []string{"page"}})
		}, []string{"schema@links"}},
		{"empty A", func(s *Schema) { s.Edges[0].A = nil }, []string{"schema@links"}},
		{"empty B", func(s *Schema) { s.Edges[0].B = nil }, []string{"schema@links"}},
		{"undeclared node kind", func(s *Schema) { s.Edges[0].B = []string{"page", "ghost"} }, []string{"schema@links"}},
		{"symmetric and acyclic", func(s *Schema) { s.Edges[1].Acyclic = true }, []string{"schema@near"}},
		{"symmetric unequal ends", func(s *Schema) { s.Edges[1].B = []string{"page", "tag"} }, []string{"schema@near"}},
		{"negative MaxIn", func(s *Schema) { s.Edges[0].MaxIn = -1 }, []string{"schema@links"}},
		{"bad trust", func(s *Schema) { s.Edges[0].Trust = []string{"maybe"} }, []string{"schema@links"}},
		{"repeated trust", func(s *Schema) { s.Edges[0].Trust = []string{Checked, Checked} }, []string{"schema@links"}},
		{"empty evidence", func(s *Schema) { s.Evidence = append(s.Evidence, "") }, []string{"schema@"}},
		{"dup evidence", func(s *Schema) { s.Evidence = append(s.Evidence, "url") }, []string{"schema@url"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s := okSchema()
			c.mod(&s)
			if got := checkFaults(t, s.Check()); !reflect.DeepEqual(got, c.want) {
				t.Fatalf("got %v want %v", got, c.want)
			}
		})
	}
}

func TestCheckOrderStable(t *testing.T) {
	s := Schema{
		Nodes:    []NodeKind{{Name: "z"}, {Name: "z"}, {Name: "a"}, {Name: "a"}},
		Edges:    []EdgeKind{{Name: "m", A: []string{"q"}, B: nil, MaxIn: -2}, {Name: "b"}},
		Evidence: []string{"e", "e", ""},
	}
	first := s.Check().Error()
	for range 20 {
		if got := s.Check().Error(); got != first {
			t.Fatalf("order changed:\n%s\nvs\n%s", first, got)
		}
	}
	var joined interface{ Unwrap() []error }
	if !errors.As(s.Check(), &joined) {
		t.Fatal("Check did not join its faults")
	}
	var prev *Fault
	for _, e := range joined.Unwrap() {
		var f *Fault
		if !errors.As(e, &f) {
			t.Fatalf("not a *Fault: %v", e)
		}
		if prev != nil && (f.At < prev.At || (f.At == prev.At && f.Say < prev.Say)) {
			t.Fatalf("not sorted by At then Say: %v after %v", f, prev)
		}
		prev = f
	}
}
