package v5doc

import (
	"errors"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

type obj = map[string]any

// world builds presets/one-item.json by hand, the way a bridge that is not encoding/json would: float64 numbers,
// []any lists.
func world() obj {
	node := func(id, behaviour string, x float64) obj {
		n := obj{"id": id, "form": "Thing", "label": id, "x": x, "z": 0.0}
		if behaviour != "" {
			n["behaviour"] = behaviour
		}
		return n
	}
	link := func(a, b, kind string) obj {
		return obj{"id": a + map[string]string{"wish": "!", "flow": ">"}[kind] + b, "kind": kind, "a": a, "b": b}
	}
	done := node("done", "", 9)
	done["outcome"] = "win"
	return obj{"v": 5.0, "tick": 0.0, "seq": 0.0, "tickSeconds": 1.0, "fell": []any{}, "mem": obj{}, "claims": []any{}, "items": []any{},
		"nodes": []any{node("you", "", -9), node("src", "press", -9), node("a", "", -3), done},
		"links": []any{link("you", "src", "wish"), link("src", "a", "flow"), link("a", "done", "flow")}}
}

func places(err error) []string {
	var out []string
	var walk func(error)
	walk = func(e error) {
		if j, ok := e.(interface{ Unwrap() []error }); ok {
			for _, x := range j.Unwrap() {
				walk(x)
			}
			return
		}
		var f *graph.Fault
		if errors.As(e, &f) {
			out = append(out, f.At)
		}
	}
	walk(err)
	return out
}

// The contract is what json.Unmarshal into any gives: float64 numbers and []any lists load.
func TestGoBuiltDocumentLoads(t *testing.T) {
	if _, _, err := Load(world()); err != nil {
		t.Fatal(err)
	}
}

// An int or a []string is not that shape: refused, once, at the place, never read as 0 or as an empty list.
func TestGoTypedDocumentRefused(t *testing.T) {
	cases := []struct {
		what, at string
		edit     func(w obj)
	}{
		{"an int for a number", "tick", func(w obj) { w["tick"] = 0 }},
		{"an int for v", "v", func(w obj) { w["v"] = 5 }},
		{"an int for a coordinate", "nodes[1].x", func(w obj) {
			ns, ok := w["nodes"].([]any)
			if !ok {
				t.Fatalf("nodes is not a []any")
			}
			n, ok := ns[1].(obj)
			if !ok {
				t.Fatalf("nodes[1] is not an obj")
			}
			n["x"] = -9
		}},
		{"a []string for fell", "fell", func(w obj) { w["fell"] = []string{} }},
		{"a []string for when", "links[1].when", func(w obj) {
			ls, ok := w["links"].([]any)
			if !ok {
				t.Fatalf("links is not a []any")
			}
			l, ok := ls[1].(obj)
			if !ok {
				t.Fatalf("links[1] is not an obj")
			}
			l["when"] = []string{"x"}
		}},
		{"a []obj for nodes", "nodes", func(w obj) { w["nodes"] = []obj{} }},
	}
	for _, c := range cases {
		w := world()
		c.edit(w)
		_, _, err := Load(w)
		if got := places(err); len(got) != 1 || got[0] != c.at {
			t.Errorf("%s: want one fault at %q, got %v (%v)", c.what, c.at, got, err)
		}
	}
}
