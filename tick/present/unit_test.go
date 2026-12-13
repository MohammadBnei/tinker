package present

import (
	"slices"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

func tnode(ord, id, kind string, attrs ...string) graph.Node {
	n := graph.Node{ID: id, Kind: kind, Attrs: map[string]string{tick.AttrOrd: ord, tick.AttrLabel: id, tick.AttrX: ord, tick.AttrZ: "0"}}
	for i := 0; i+1 < len(attrs); i += 2 {
		n.Attrs[attrs[i]] = attrs[i+1]
	}
	return n
}

func tlink(ord, kind, a, b string) graph.Edge {
	return graph.Edge{Kind: kind, A: a, B: b, Attrs: map[string]string{tick.AttrOrd: ord}}
}

func tload(t *testing.T, ns []graph.Node, es []graph.Edge, m tick.Marking) (*graph.Graph, tick.Marking) {
	t.Helper()
	m.TickSeconds = 1
	g, m, err := tick.Load(ns, es, m)
	if err != nil {
		t.Fatal(err)
	}
	return g, m
}

func viewJSON(g *graph.Graph, m tick.Marking) string {
	return string(AppendView(nil, Present(g, m, nil, Opts{})))
}

// A gate with no inputs still writes need, needs and inputs: "need":"≥0","needs":0,"inputs":[].
func TestGateWithNoInputs(t *testing.T) {
	g, m := tload(t, []graph.Node{tnode("0", "g", tick.KindAll)}, nil, tick.Marking{})
	got := viewJSON(g, m)
	if !strings.Contains(got, `"id":"g","inputs":[],"label":"g","need":"≥0","needs":0,`) {
		t.Errorf("gate with no inputs: %s", got)
	}
}

// Node ids that are numbers or Object.prototype names read as plain ids: a label, a count, no JS leak.
func TestNumericAndPrototypeIds(t *testing.T) {
	g, m := tload(t, []graph.Node{
		tnode("0", "7", tick.KindThing, tick.AttrCapacity, "2"),
		tnode("1", "constructor", tick.KindThing, tick.AttrCapacity, "3"),
		tnode("2", "toString", tick.KindThing),
	}, nil, tick.Marking{})
	got := viewJSON(g, m)
	for _, want := range []string{
		`"count":"0/2"`, `"count":"0/3"`, `"id":"toString","label":"toString"`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %s in %s", want, got)
		}
	}
	if strings.Contains(got, "function") || strings.Contains(got, "undefined") {
		t.Errorf("JS leaked: %s", got)
	}
}

// Object.entries lists array-index keys first, in numeric order, then the rest as inserted.
func TestJSEntries(t *testing.T) {
	eq(t, jsEntries([]string{"fuse", "10", "2", "x", "007", "0"}), []string{"0", "2", "10", "fuse", "x", "007"})
}

// A gateKey tie goes to the first live key in item order; the view follows the item order (so the permutation
// promise of present.ts holds only without a tie).
func TestGateKeyTie(t *testing.T) {
	ns := []graph.Node{tnode("0", "p", tick.KindThing), tnode("1", "g", tick.KindAll), tnode("2", "s", tick.KindSource)}
	es := []graph.Edge{tlink("0", tick.EdgeCause, "p", "g")}
	a := tick.Item{Subject: "1", Version: 1, At: "p", From: "s"}
	b := tick.Item{Subject: "2", Version: 1, At: "p", From: "s"}
	for _, items := range [][]tick.Item{{a, b}, {b, a}} {
		g, m := tload(t, ns, es, tick.Marking{Items: items})
		f := newFacts(g, m, nil)
		f.live = f.liveKeys()
		if got, want := f.gateKey("g"), tick.KeyOf(items[0]); got != want {
			t.Errorf("gateKey %q, want the first live key %q", got, want)
		}
	}
}

// statusOrder's walk is a loop: a two-node cause ring that never switched, read at tick 10000, costs no stack
// and reads as nobody's.
func TestStatusOrderRingAtTick10000(t *testing.T) {
	ns := []graph.Node{
		tnode("0", "x", tick.KindAny), tnode("1", "y", tick.KindAny),
		tnode("2", "p", tick.KindThing), tnode("3", "q", tick.KindThing), tnode("4", "s", tick.KindSource),
	}
	es := []graph.Edge{tlink("0", tick.EdgeCause, "x", "y"), tlink("1", tick.EdgeCause, "y", "x")}
	m := tick.Marking{Tick: 10000, Items: []tick.Item{{Subject: "1", Version: 1, At: "p", From: "s", Since: 5}, {Subject: "2", Version: 1, At: "q", From: "s", Since: 6}}}
	g, m := tload(t, ns, es, m)
	f := newFacts(g, m, []tick.Event{{T: "spawned", Tick: 5, Key: "1@1", At: "p", By: tick.Ref{Node: "x", Tick: 10000}}})
	got := f.statusOrder()
	if len(got) != 2 || got[0].Subject != "2" {
		t.Errorf("order %v: the newer item goes first when nobody pressed", got)
	}
}

func TestFlagsPassThrough(t *testing.T) {
	g, m := tload(t, []graph.Node{tnode("0", "a", tick.KindThing)}, nil, tick.Marking{})
	got := string(AppendView(nil, Present(g, m, nil, Opts{Flags: map[string][]string{"a": {"stale", "bogus", "unknown", "stale"}}})))
	if !strings.Contains(got, `"flags":["unknown","stale"]`) { // Marks order, deduped, "bogus" ignored
		t.Errorf("flags: %s", got)
	}
	if !slices.Equal(Marks, []string{"unknown", "stale", "switch"}) {
		t.Error("Marks")
	}
}
