package graph

import (
	"reflect"
	"sort"
	"strings"
	"testing"
)

// walkGraph fills a Graph directly: nodes are "id:kind" (word or sense, sense a junction), edges "a-b".
func walkGraph(nodes string, edges ...string) *Graph {
	g := &Graph{
		schema: Schema{Nodes: []NodeKind{{Name: "word"}, {Name: "sense", Junction: true}}},
		byID:   map[string]int{},
		inc:    map[string][]int{},
	}
	for f := range strings.FieldsSeq(nodes) {
		p := strings.SplitN(f, ":", 2)
		g.nodes = append(g.nodes, Node{ID: p[0], Kind: p[1]})
	}
	sort.Slice(g.nodes, func(i, j int) bool { return g.nodes[i].ID < g.nodes[j].ID })
	for i, n := range g.nodes {
		g.byID[n.ID] = i
	}
	for _, s := range edges {
		p := strings.SplitN(s, "-", 2)
		g.edges = append(g.edges, Edge{Kind: "rel", A: p[0], B: p[1]})
	}
	sort.Slice(g.edges, func(i, j int) bool { return g.edges[i].A+"|"+g.edges[i].B < g.edges[j].A+"|"+g.edges[j].B })
	for i, e := range g.edges {
		g.inc[e.A] = append(g.inc[e.A], i)
		g.inc[e.B] = append(g.inc[e.B], i)
	}
	return g
}

func TestWalkChain(t *testing.T) {
	g := walkGraph("a:word b:word c:word d:word", "a-b", "b-c", "c-d")
	want := []Reach{{"a", 0, ""}, {"b", 1, "a"}, {"c", 2, "b"}, {"d", 3, "c"}}
	if got := Walk(g, "a", 9, nil); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
	// reversed direction: the edge is read from either end
	if got := Walk(g, "d", 9, nil); got[3].ID != "a" || got[3].Hops != 3 {
		t.Fatalf("got %v", got)
	}
}

func TestWalkJunctionCostsZero(t *testing.T) {
	g := walkGraph("w1:word w2:word s:sense", "w1-s", "s-w2")
	want := []Reach{{"w1", 0, ""}, {"s", 0, "w1"}, {"w2", 1, "s"}}
	if got := Walk(g, "w1", 9, nil); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
}

func TestWalkMax(t *testing.T) {
	g := walkGraph("a:word b:word c:word", "a-b", "b-c")
	if got := Walk(g, "a", 1, nil); len(got) != 2 || got[1].ID != "b" {
		t.Fatalf("got %v", got)
	}
	if got := Walk(g, "a", 0, nil); len(got) != 1 {
		t.Fatalf("got %v", got)
	}
}

func TestWalkFollow(t *testing.T) {
	g := walkGraph("a:word b:word c:word", "a-b", "a-c")
	got := Walk(g, "a", 9, func(e Edge) bool { return e.B != "c" })
	if len(got) != 2 || got[1].ID != "b" {
		t.Fatalf("got %v", got)
	}
}

func TestWalkTieBreak(t *testing.T) {
	g := walkGraph("a:word b:word c:word z:word", "a-c", "a-b", "b-z", "c-z")
	got := Walk(g, "a", 9, nil)
	if got[3].ID != "z" || got[3].Via != "b" {
		t.Fatalf("got %v", got)
	}
	// a tie between a word and a junction's sense: the smaller settled neighbour wins
	g = walkGraph("f:word m:word a:sense x:word", "f-m", "m-a", "m-x", "a-x")
	want := []Reach{{"f", 0, ""}, {"a", 1, "m"}, {"m", 1, "f"}, {"x", 2, "a"}}
	if got := Walk(g, "f", 9, nil); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
	// two junctions side by side, both reached through a larger-id word: no Via cycle
	g = walkGraph("w:word j1:sense j2:sense f:word", "f-w", "w-j1", "w-j2", "j1-j2")
	r := Walk(g, "f", 9, nil)
	if p := Path(r, "j2"); p[0] != "f" || len(p) != 4 {
		t.Fatalf("path %v from %v", p, r)
	}
}

func TestWalkJunctionEdges(t *testing.T) {
	// a junction sorting before the focus: the focus stays first
	g := walkGraph("z:word a:sense w:word", "z-a", "a-w")
	want := []Reach{{"z", 0, ""}, {"a", 0, "z"}, {"w", 1, "a"}}
	if got := Walk(g, "z", 9, nil); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
	// follow rejects the junction's far edge
	got := Walk(g, "z", 9, func(e Edge) bool { return e.B != "w" })
	if want := []Reach{{"z", 0, ""}, {"a", 0, "z"}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
	// a junction as the focus
	g = walkGraph("w1:word s:sense w2:word", "w1-s", "s-w2")
	want = []Reach{{"s", 0, ""}, {"w1", 1, "s"}, {"w2", 1, "s"}}
	if got := Walk(g, "s", 9, nil); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
}

func TestWalkUnknown(t *testing.T) {
	g := walkGraph("a:word")
	if got := Walk(g, "nope", 3, nil); got != nil {
		t.Fatalf("got %v", got)
	}
}

func TestPath(t *testing.T) {
	g := walkGraph("a:word b:word c:word d:word", "a-b", "b-c")
	r := Walk(g, "a", 9, nil)
	if got := Path(r, "c"); !reflect.DeepEqual(got, []string{"a", "b", "c"}) {
		t.Fatalf("got %v", got)
	}
	if got := Path(r, "a"); !reflect.DeepEqual(got, []string{"a"}) {
		t.Fatalf("got %v", got)
	}
	if got := Path(r, "d"); got != nil {
		t.Fatalf("got %v", got)
	}
}

func TestWalkDeterministic(t *testing.T) {
	g := walkGraph("a:word b:word c:word s:sense t:sense x:word", "a-b", "a-s", "s-c", "s-t", "t-x", "b-x", "c-x")
	if r1, r2 := Walk(g, "a", 9, nil), Walk(g, "a", 9, nil); !reflect.DeepEqual(r1, r2) {
		t.Fatalf("%v != %v", r1, r2)
	}
}
