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
	j, ok := err.(interface{ Unwrap() []error })
	if !ok {
		t.Fatalf("not joined: %v", err)
	}
	for _, e := range j.Unwrap() {
		var f *Fault
		if !errors.As(e, &f) {
			t.Fatalf("not a *Fault: %v", e)
		}
		out = append(out, f)
	}
	return out
}

func nd(id, kind string) Node { return Node{ID: id, Kind: kind} }

func TestFaults(t *testing.T) {
	items := []Node{nd("a", "item"), nd("b", "item"), nd("c", "item")}
	hubItem := []Node{nd("h", "hub"), nd("a", "item")}
	cases := []struct {
		name  string
		nodes []Node
		edges []Edge
		want  []string // every fault, as "code at", in report order
	}{
		{"unknown node kind", []Node{nd("q", "nope")}, nil, []string{"unknown-kind q"}},
		{"unknown edge kind", items, []Edge{{Kind: "nope", A: "a", B: "b"}}, []string{"unknown-kind nope|a|b"}},
		{"dup node", append([]Node{nd("a", "item")}, items...), nil, []string{"dup-node a"}},
		{"dup edge", items, []Edge{{Kind: "to", A: "a", B: "b", Trust: Checked}, {Kind: "to", A: "a", B: "b", Trust: Checked}}, []string{"dup-edge to|a|b"}},
		{"unknown ref", items, []Edge{{Kind: "to", A: "a", B: "zz", Trust: Checked}}, []string{"unknown-ref to|a|zz"}},
		{"self-link", items, []Edge{{Kind: "to", A: "a", B: "a", Trust: Checked}}, []string{"self-link to|a|a"}},
		{"self-link to missing node", items, []Edge{{Kind: "to", A: "z", B: "z", Trust: Checked}}, []string{"self-link to|z|z", "unknown-ref to|z|z"}},
		{"domain", items, []Edge{{Kind: "tag", A: "a", B: "b"}}, []string{"domain tag|a|b"}},
		{"undeclared end kind skips domain", []Node{nd("q", "nope"), nd("a", "item")}, []Edge{{Kind: "tag", A: "q", B: "a"}}, []string{"unknown-kind q"}},
		{"max-in", items, []Edge{{Kind: "to", A: "a", B: "c", Trust: Checked}, {Kind: "to", A: "b", B: "c", Trust: Checked}}, []string{"max-in c"}},
		{"max-in symmetric", append(append([]Node(nil), items...), nd("d", "item")), []Edge{{Kind: "near", A: "a", B: "b"}, {Kind: "near", A: "c", B: "a"}, {Kind: "near", A: "a", B: "d"}}, []string{"max-in a"}},
		{"cycle", items, []Edge{{Kind: "to", A: "c", B: "a", Trust: Checked}, {Kind: "to", A: "a", B: "b", Trust: Checked}, {Kind: "to", A: "b", B: "c", Trust: Checked}}, []string{"cycle a"}},
		{"trust missing", items, []Edge{{Kind: "to", A: "a", B: "b"}}, []string{"trust to|a|b"}},
		{"trust on kind without", items, []Edge{{Kind: "near", A: "a", B: "b", Trust: Checked}}, []string{"trust near|a|b"}},
		{"node attr", []Node{{ID: "a", Kind: "item", Attrs: map[string]string{"y": "1"}}}, nil, []string{"attr a"}},
		{"edge attr", hubItem, []Edge{{Kind: "tag", A: "h", B: "a", Attrs: map[string]string{"q": "1"}}}, []string{"attr tag|h|a"}},
		{"evidence", hubItem, []Edge{{Kind: "tag", A: "h", B: "a", Evidence: []Evidence{{Kind: "gossip"}}}}, []string{"evidence tag|h|a"}},
	}
	for _, c := range cases {
		g, err := New(testSchema(), c.nodes, c.edges)
		if g != nil {
			t.Errorf("%s: graph not nil", c.name)
		}
		var got []string
		for _, f := range faults(t, err) {
			got = append(got, f.Code+" "+f.At)
		}
		if strings.Join(got, "; ") != strings.Join(c.want, "; ") {
			t.Errorf("%s: faults %q, want %q", c.name, got, c.want)
		}
	}
}

func TestAppendStrInvalidUTF8(t *testing.T) {
	if got, want := string(AppendString(nil, "a\xffb\xc3é\x00")), `"a\ufffdb\ufffdé\u0000"`; got != want {
		t.Errorf("got %s, want %s", got, want)
	}
}

func TestAppendStringShortEscapes(t *testing.T) {
	if got, want := string(AppendString(nil, "\b\f\n\r\t\x01\"\\")), `"\b\f\n\r\t\u0001\"\\"`; got != want {
		t.Errorf("got %s, want %s", got, want)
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
	// keys sort as strings: near, tag, to
	want := "near|a|c tag|h|a to|a|b to|b|c"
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
	// here no a/b list is empty, so stdlib output happens to match; MarshalJSON writes empty lists as [] where stdlib
	// would write null, so stdlib output is not the canonical form in general
	std, err := json.Marshal(back)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(std, b1) {
		t.Errorf("differs from encoding/json:\n%s\n%s", b1, std)
	}
}
