package graph

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func testSchema() Schema {
	return Schema{
		Name:  "t",
		Nodes: []NodeKind{{Name: "item", Attrs: []string{"x", "z"}}, {Name: "hub", Junction: true}},
		Edges: []EdgeKind{
			{Name: "to", A: []string{"item", "hub"}, B: []string{"item", "hub"}, Acyclic: true, MaxIn: 1, Trust: []string{Checked, Unchecked}},
			{Name: "near", A: []string{"item"}, B: []string{"item"}, Symmetric: true, MaxIn: 2},
			{Name: "tag", A: []string{"hub"}, B: []string{"item"}, Attrs: []string{"w"}},
		},
		Evidence: []string{"doc"},
	}
}

func faults(t *testing.T, err error) []*Fault {
	t.Helper()
	if err == nil {
		t.Fatal("want fault, got nil")
	}
	var out []*Fault
	for _, e := range err.(interface{ Unwrap() []error }).Unwrap() {
		out = append(out, e.(*Fault))
	}
	return out
}

func nd(id, kind string) Node { return Node{ID: id, Kind: kind} }

func TestFaults(t *testing.T) {
	items := []Node{nd("a", "item"), nd("b", "item"), nd("c", "item")}
	cases := []struct {
		code  string
		at    string
		nodes []Node
		edges []Edge
	}{
		{CodeUnknownKind, "q", []Node{nd("q", "nope")}, nil},
		{CodeUnknownKind, "nope|a|b", items, []Edge{{Kind: "nope", A: "a", B: "b"}}},
		{CodeDupNode, "a", append([]Node{nd("a", "item")}, items...), nil},
		{CodeDupEdge, "to|a|b", items, []Edge{{Kind: "to", A: "a", B: "b", Trust: Checked}, {Kind: "to", A: "a", B: "b", Trust: Checked}}},
		{CodeUnknownRef, "to|a|zz", items, []Edge{{Kind: "to", A: "a", B: "zz", Trust: Checked}}},
		{CodeSelfLink, "to|a|a", items, []Edge{{Kind: "to", A: "a", B: "a", Trust: Checked}}},
		{CodeDomain, "tag|a|b", items, []Edge{{Kind: "tag", A: "a", B: "b"}}},
		{CodeMaxIn, "c", items, []Edge{{Kind: "to", A: "a", B: "c", Trust: Checked}, {Kind: "to", A: "b", B: "c", Trust: Checked}}},
		{CodeMaxIn, "a", items, []Edge{{Kind: "near", A: "a", B: "b"}, {Kind: "near", A: "c", B: "a"}, {Kind: "near", A: "a", B: "a2"}}[:2]},
		{CodeCycle, "a", items, []Edge{{Kind: "to", A: "c", B: "a", Trust: Checked}, {Kind: "to", A: "a", B: "b", Trust: Checked}, {Kind: "to", A: "b", B: "c", Trust: Checked}}},
		{CodeTrust, "to|a|b", items, []Edge{{Kind: "to", A: "a", B: "b"}}},
		{CodeTrust, "near|a|b", items, []Edge{{Kind: "near", A: "a", B: "b", Trust: Checked}}},
		{CodeAttr, "a", []Node{{ID: "a", Kind: "item", Attrs: map[string]string{"y": "1"}}}, nil},
		{CodeAttr, "tag|h|a", []Node{nd("h", "hub"), nd("a", "item")}, []Edge{{Kind: "tag", A: "h", B: "a", Attrs: map[string]string{"q": "1"}}}},
		{CodeEvidence, "tag|h|a", []Node{nd("h", "hub"), nd("a", "item")}, []Edge{{Kind: "tag", A: "h", B: "a", Evidence: []Evidence{{Kind: "gossip"}}}}},
	}
	for _, c := range cases {
		if c.code == CodeMaxIn && c.at == "a" {
			// near has MaxIn 2: three edges at a
			c.edges = []Edge{{Kind: "near", A: "a", B: "b"}, {Kind: "near", A: "c", B: "a"}, {Kind: "near", A: "a", B: "d"}}
			c.nodes = append(append([]Node(nil), items...), nd("d", "item"))
		}
		g, err := New(testSchema(), c.nodes, c.edges)
		if g != nil {
			t.Errorf("%s: graph not nil", c.code)
		}
		found := false
		for _, f := range faults(t, err) {
			if f.Code == c.code && f.At == c.at {
				found = true
			}
		}
		if !found {
			t.Errorf("%s at %s: not reported in %v", c.code, c.at, err)
		}
	}
}

func TestFaultOrder(t *testing.T) {
	_, err := New(testSchema(), []Node{nd("b", "x"), nd("a", "x"), nd("a", "item")}, nil)
	fs := faults(t, err)
	if len(fs) != 3 || fs[0].Code != CodeDupNode || fs[1].At != "a" || fs[2].At != "b" {
		t.Errorf("order: %v", err)
	}
	var f *Fault
	if !errors.As(err, &f) {
		t.Error("errors.As")
	}
}

func clean() ([]Node, []Edge) {
	return []Node{nd("c", "item"), nd("a", "item"), {ID: "b", Kind: "item", Attrs: map[string]string{"x": "1"}}, nd("h", "hub")},
		[]Edge{
			{Kind: "to", A: "b", B: "c", Trust: Unchecked},
			{Kind: "near", A: "c", B: "a", Evidence: []Evidence{{Kind: "doc", Ref: "r", Say: "a \"quote\"\n"}}},
			{Kind: "to", A: "a", B: "b", Trust: Checked},
			{Kind: "tag", A: "h", B: "a", Attrs: map[string]string{"w": "2"}},
		}
}

func TestClean(t *testing.T) {
	ns, es := clean()
	g, err := New(testSchema(), ns, es)
	if err != nil {
		t.Fatal(err)
	}
	ns[0].ID = "mutated"
	ns[2].Attrs["x"] = "mutated"
	var ids []string
	for _, n := range g.Nodes() {
		ids = append(ids, n.ID)
	}
	if strings.Join(ids, "") != "abch" {
		t.Errorf("nodes %v", ids)
	}
	if n, ok := g.Node("b"); !ok || n.Attrs["x"] != "1" {
		t.Errorf("Node b: %v %v", n, ok)
	}
	if _, ok := g.Node("zz"); ok {
		t.Error("Node zz")
	}
	var keys []string
	for _, e := range g.Edges() {
		keys = append(keys, g.Schema().Key(e.Kind, e.A, e.B))
	}
	want := "near|a|c to|a|b to|b|c tag|h|a"
	// keys sort as strings: near, tag, to
	want = "near|a|c tag|h|a to|a|b to|b|c"
	if strings.Join(keys, " ") != want {
		t.Errorf("edges %v", keys)
	}
	var inc []string
	for _, e := range g.Incident("a") {
		inc = append(inc, e.Kind)
	}
	if strings.Join(inc, " ") != "near tag to" {
		t.Errorf("incident a: %v", inc)
	}
	if len(g.Incident("zz")) != 0 {
		t.Error("incident zz")
	}
}

func TestSymmetricOrder(t *testing.T) {
	g, err := New(testSchema(), []Node{nd("a", "item"), nd("b", "item")}, []Edge{{Kind: "near", A: "b", B: "a"}})
	if err != nil {
		t.Fatal(err)
	}
	if e := g.Edges()[0]; e.A != "a" || e.B != "b" {
		t.Errorf("ends %s %s", e.A, e.B)
	}
	// the same pair the other way round is a duplicate
	_, err = New(testSchema(), []Node{nd("a", "item"), nd("b", "item")}, []Edge{{Kind: "near", A: "b", B: "a"}, {Kind: "near", A: "a", B: "b"}})
	if fs := faults(t, err); fs[0].Code != CodeDupEdge {
		t.Errorf("%v", err)
	}
}

func TestMarshalJSON(t *testing.T) {
	ns, es := clean()
	g, err := New(testSchema(), ns, es)
	if err != nil {
		t.Fatal(err)
	}
	b1, _ := g.MarshalJSON()
	// shuffled input order
	ns2, es2 := clean()
	ns2[0], ns2[3] = ns2[3], ns2[0]
	es2[0], es2[2] = es2[2], es2[0]
	g2, err := New(testSchema(), ns2, es2)
	if err != nil {
		t.Fatal(err)
	}
	b2, _ := g2.MarshalJSON()
	b3, _ := g.MarshalJSON()
	if !bytes.Equal(b1, b2) || !bytes.Equal(b1, b3) {
		t.Errorf("not stable:\n%s\n%s", b1, b2)
	}
	var back struct {
		Schema Schema `json:"schema"`
		Nodes  []Node `json:"nodes"`
		Edges  []Edge `json:"edges"`
	}
	if err := json.Unmarshal(b1, &back); err != nil {
		t.Fatalf("%v\n%s", err, b1)
	}
	if back.Schema.Name != "t" || len(back.Schema.Edges) != 3 || len(back.Nodes) != 4 || len(back.Edges) != 4 {
		t.Errorf("parsed %+v", back)
	}
	if back.Edges[0].Evidence[0].Say != "a \"quote\"\n" || back.Nodes[1].Attrs["x"] != "1" {
		t.Errorf("parsed values %+v", back)
	}
	// the stdlib encoding of the parsed value is the canonical form (same field order, same omissions)
	std, _ := json.Marshal(back)
	if !bytes.Equal(std, b1) {
		t.Errorf("differs from encoding/json:\n%s\n%s", b1, std)
	}
}
