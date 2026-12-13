package tick_test

import (
	"bytes"
	"os"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
	"git.bnei.dev/MohammadBnei/tinker/tick/v5json"
)

func preset(t *testing.T, name string) (*graph.Graph, tick.Marking, []byte) {
	t.Helper()
	b, err := os.ReadFile("../presets/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	g, m, err := v5json.Load(b)
	if err != nil {
		t.Fatal(err)
	}
	return g, m, b
}

func nd(id, kind, label, x string, extra ...string) graph.Node {
	a := map[string]string{tick.AttrLabel: label, tick.AttrX: x, tick.AttrZ: "0"}
	for i := 0; i < len(extra); i += 2 {
		a[extra[i]] = extra[i+1]
	}
	return graph.Node{ID: id, Kind: kind, Attrs: a}
}

func ln(kind, a, b string) graph.Edge {
	return graph.Edge{Kind: kind, A: a, B: b, Attrs: map[string]string{}}
}

// world is a graph and its marking, moved by edits that must all succeed.
type world struct {
	t *testing.T
	g *graph.Graph
	m tick.Marking
}

func (w *world) ok(g *graph.Graph, m tick.Marking, err error) {
	w.t.Helper()
	if err != nil {
		w.t.Fatal(err)
	}
	w.g, w.m = g, m
}
func (w *world) place(n graph.Node) {
	w.t.Helper()
	g, m, err := tick.Place(w.g, w.m, n)
	w.ok(g, m, err)
}
func (w *world) link(e graph.Edge) {
	w.t.Helper()
	g, m, err := tick.Link(w.g, w.m, e)
	w.ok(g, m, err)
}
func (w *world) remove(id string) {
	w.t.Helper()
	g, m, err := tick.Remove(w.g, w.m, id)
	w.ok(g, m, err)
}

func empty(t *testing.T) *world {
	g, m, err := tick.Load(nil, nil, tick.Marking{TickSeconds: 1})
	if err != nil {
		t.Fatal(err)
	}
	return &world{t: t, g: g, m: m}
}

func TestBuildOneItem(t *testing.T) {
	_, _, want := preset(t, "one-item")
	w := empty(t)
	w.place(nd("you", tick.KindThing, "you", "-9", tick.AttrZ, "6"))
	w.place(nd("src", tick.KindSource, "source", "-9"))
	w.place(nd("a", tick.KindThing, "a", "-3"))
	w.place(nd("b", tick.KindThing, "b", "3"))
	w.place(nd("done", tick.KindThing, "done", "9", tick.AttrOutcome, "win"))
	w.link(ln(tick.EdgeWish, "you", "src"))
	w.link(ln(tick.EdgeFlow, "src", "a"))
	w.link(ln(tick.EdgeFlow, "a", "b"))
	w.link(ln(tick.EdgeFlow, "b", "done"))
	// the build leaves no claims; the preset's baseline is empty too
	if got := tick.ExportV5(w.g, w.m); !bytes.Equal(got, want) {
		t.Fatalf("built world differs from presets/one-item.json:\n%s\n%s", got, want)
	}
}

func TestPlaceKeepsOrd(t *testing.T) {
	g, m, _ := preset(t, "one-item")
	before := tick.ExportV5(g, m)
	g2, m2, err := tick.Place(g, m, nd("a", tick.KindThing, "a2", "-3"))
	if err != nil {
		t.Fatal(err)
	}
	if n, _ := g2.Node("a"); n.Attrs[tick.AttrOrd] != "2" || n.Attrs[tick.AttrLabel] != "a2" {
		t.Fatalf("replaced node: %v", n.Attrs)
	}
	g3, m3, err := tick.Place(g2, m2, nd("a", tick.KindThing, "a", "-3"))
	if err != nil || !bytes.Equal(tick.ExportV5(g3, m3), before) {
		t.Fatalf("relabel and back is not the same world: %v", err)
	}
}

func TestRemoveRoundTrip(t *testing.T) {
	g, m, _ := preset(t, "one-item")
	before := tick.ExportV5(g, m)
	w := &world{t: t, g: g, m: m}
	w.remove("b>done")
	w.remove("done")
	w.place(nd("done", tick.KindThing, "done", "9", tick.AttrOutcome, "win"))
	w.link(ln(tick.EdgeFlow, "b", "done"))
	if !bytes.Equal(tick.ExportV5(w.g, w.m), before) {
		t.Fatal("remove then place is not the same world")
	}
	if _, _, err := tick.Remove(g, m, "nope"); err == nil {
		t.Fatal("removing an unknown id must fail")
	}
}

func TestRemoveRefusals(t *testing.T) {
	// a node held by another link's when term
	w := empty(t)
	w.place(nd("s", tick.KindState, "s", "0"))
	w.place(nd("src", tick.KindSource, "src", "1"))
	w.place(nd("p", tick.KindThing, "p", "2"))
	w.place(nd("q", tick.KindThing, "q", "3"))
	w.link(ln(tick.EdgeFlow, "src", "p"))
	e := ln(tick.EdgeFlow, "p", "q")
	e.Attrs[tick.AttrWhen] = "s"
	w.link(e)
	if _, _, err := tick.Remove(w.g, w.m, "s"); err == nil {
		t.Fatal("removing a node a when term names must be refused")
	}
	if _, _, err := tick.Remove(w.g, w.m, "src"); err != nil {
		t.Fatalf("a free node goes: %v", err)
	}
	// a node holding an item
	cg, cm, _ := preset(t, "cluster")
	if len(cm.Items) == 0 {
		t.Fatal("cluster starts with items")
	}
	if _, _, err := tick.Remove(cg, cm, cm.Items[0].At); err == nil {
		t.Fatal("removing a node that holds an item must be refused")
	}
}

func TestEditRefusedWithFaults(t *testing.T) {
	g, m, _ := preset(t, "one-item")
	bad := nd("a", tick.KindThing, "a", "-3", tick.AttrOutcome, "draw")
	if g2, _, err := tick.Place(g, m, bad); err == nil || g2 != nil {
		t.Fatalf("an invalid node must be refused, got %v", err)
	}
	if _, _, err := tick.Link(g, m, ln(tick.EdgeFlow, "a", "ghost")); err == nil {
		t.Fatal("a link to nowhere must be refused")
	}
}

func TestResetCluster(t *testing.T) {
	g, m, _ := preset(t, "cluster")
	seed := m.Items
	if len(seed) != 5 {
		t.Fatalf("cluster starts with 5 pods, got %d", len(seed))
	}
	want := tick.ExportV5(g, m)
	// run a few ticks, then Reset
	cur := m
	for i := 0; i < 3; i++ {
		cur, _ = tick.Step(g, cur, nil)
	}
	if bytes.Equal(tick.ExportV5(g, cur), want) {
		t.Fatal("stepping changed nothing; the test proves nothing")
	}
	if got := tick.ExportV5(g, tick.Reset(g, cur, seed)); !bytes.Equal(got, want) {
		t.Fatalf("Reset differs from the preset:\n%s\n%s", got, want)
	}
}
