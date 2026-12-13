package graph

import "testing"

func TestKeyOrdersSymmetricEnds(t *testing.T) {
	s := Schema{Edges: []EdgeKind{{Name: "like", Symmetric: true}, {Name: "to"}}}
	if a, b := s.Key("like", "b", "a"), s.Key("like", "a", "b"); a != b || a != "like|a|b" {
		t.Fatalf("symmetric key: %q %q", a, b)
	}
	c := Schema{Edges: []EdgeKind{{Name: "r|x"}, {Name: "r"}}}
	if c.Key("r|x", "y", "z") == c.Key("r", "x|y", "z") {
		t.Fatal("keys collide across a | in a kind or an id")
	}
	if k := s.Key("to", "b", "a"); k != "to|b|a" {
		t.Fatalf("directed key kept its order: %q", k)
	}
}

func TestSortedKeys(t *testing.T) {
	got := sortedKeys(map[string]int{"b": 1, "a": 2, "c": 3})
	if len(got) != 3 || got[0] != "a" || got[1] != "b" || got[2] != "c" {
		t.Fatalf("sortedKeys: %v", got)
	}
}
