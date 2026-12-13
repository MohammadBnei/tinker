package tick

import (
	"errors"
	"math"
	"strconv"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

var ordSeq = 1000

// nd and ed build a node and an edge with the required attrs; kv overrides them, and a "\x00" value deletes one.
func nd(id, kind string, kv ...string) graph.Node {
	ordSeq++
	return graph.Node{ID: id, Kind: kind, Attrs: attrs(map[string]string{AttrOrd: strconv.Itoa(ordSeq), AttrLabel: id, AttrX: "0", AttrZ: "0"}, kv)}
}

func ed(kind, a, b string, kv ...string) graph.Edge {
	ordSeq++
	return graph.Edge{Kind: kind, A: a, B: b, Attrs: attrs(map[string]string{AttrOrd: strconv.Itoa(ordSeq)}, kv)}
}

func attrs(m map[string]string, kv []string) map[string]string {
	for i := 0; i+1 < len(kv); i += 2 {
		if kv[i+1] == "\x00" {
			delete(m, kv[i])
		} else {
			m[kv[i]] = kv[i+1]
		}
	}
	return m
}

type W struct {
	nodes []graph.Node
	edges []graph.Edge
}

// base is a valid world: a wish-fed source into a place into an outcome, a state, a button, a clock.
func base() *W {
	return &W{
		nodes: []graph.Node{
			nd("you", KindThing), nd("src", KindSource), nd("a", KindThing), nd("done", KindThing, AttrOutcome, "win"),
			nd("st", KindState), nd("btn", KindButton), nd("clk", KindClock, AttrPeriod, "4", AttrPhase, "0"),
		},
		edges: []graph.Edge{
			ed(EdgeWish, "you", "src"), ed(EdgeFlow, "src", "a"), ed(EdgeFlow, "a", "done"),
		},
	}
}

func (w *W) node(id string) graph.Node {
	for _, n := range w.nodes {
		if n.ID == id {
			return n
		}
	}
	panic(id)
}

func (w *W) set(id string, kv ...string) { attrs(w.node(id).Attrs, kv) }

func (w *W) setEdge(i int, kv ...string) { attrs(w.edges[i].Attrs, kv) }

func faults(err error) map[string]bool {
	out := map[string]bool{}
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
			out[f.Code] = true
		}
	}
	if err != nil {
		walk(err)
	}
	return out
}

func load(w *W, m Marking) error {
	_, _, err := Load(w.nodes, w.edges, m)
	return err
}

var m1 = Marking{TickSeconds: 1}

func TestBaseLoads(t *testing.T) {
	if err := load(base(), m1); err != nil {
		t.Fatal(err)
	}
}

// Every Check fault code has a failing case.
func TestCheckRefusals(t *testing.T) {
	cases := []struct {
		code string
		mut  func(w *W)
	}{
		{CodeID, func(w *W) { w.nodes = append(w.nodes, nd("bad id", KindThing)) }},
		{CodeID, func(w *W) { w.nodes = append(w.nodes, nd("-a", KindThing)) }},
		{CodeOrd, func(w *W) { w.set("a", AttrOrd, "x") }},
		{CodeOrd, func(w *W) { w.set("a", AttrOrd, "01") }},
		{CodeOrd, func(w *W) { w.set("a", AttrOrd, "-1") }},
		{CodeOrd, func(w *W) { w.set("a", AttrOrd, "\x00") }},
		{CodeOrd, func(w *W) { w.set("a", AttrOrd, w.node("you").Attrs[AttrOrd]) }},
		{CodeOrd, func(w *W) { w.setEdge(1, AttrOrd, w.edges[0].Attrs[AttrOrd]) }},
		{CodeOwner, func(w *W) { w.nodes = append(w.nodes, nd("owner", KindState)) }},
		{CodeRequired, func(w *W) { w.set("a", AttrLabel, "\x00") }},
		{CodeRequired, func(w *W) { w.set("a", AttrX, "\x00") }},
		{CodeNumber, func(w *W) { w.set("a", AttrX, "1.0") }},
		{CodeNumber, func(w *W) { w.set("a", AttrZ, "-0") }},
		{CodeNumber, func(w *W) { w.set("a", AttrZ, "1e3") }},
		{CodeNumber, func(w *W) { w.set("a", AttrX, "NaN") }},
		{CodeParam, func(w *W) { w.nodes = append(w.nodes, nd("q", KindQueue)) }},
		{CodeParam, func(w *W) { w.set("a", AttrCapacity, "0") }},
		{CodeParam, func(w *W) { w.set("a", AttrDelay, "361") }},
		{CodeParam, func(w *W) { w.set("a", AttrDelay, "1.5") }},
		{CodeParam, func(w *W) { w.set("clk", AttrPhase, "4") }},
		{CodeParam, func(w *W) { w.set("clk", AttrPeriod, "361") }},
		{CodeParam, func(w *W) { w.nodes = append(w.nodes, nd("c", KindCount, AttrN, "0")) }},
		{CodeOutcome, func(w *W) { w.set("done", AttrOutcome, "maybe") }},
		{CodeOutcome, func(w *W) { w.set("done", AttrCapacity, "1") }},
		{CodeRoute, func(w *W) { w.set("a", AttrRoute, "round-robin") }},
		{CodeStart, func(w *W) { w.set("st", AttrStart, "off") }},
		{CodeStart, func(w *W) {
			w.edges = append(w.edges, ed(EdgeCause, "a", "st"))
			w.set("st", AttrStart, "on")
		}},
		{CodeWhen, func(w *W) { w.setEdge(2, AttrWhen, "ghost") }},
		{CodeWhen, func(w *W) { w.setEdge(2, AttrWhen, "a") }},
		{CodeWhen, func(w *W) { w.setEdge(2, AttrWhen, "st,!") }},
		{CodeWhen, func(w *W) { w.setEdge(2, AttrWhen, "") }},
		{CodeFrom, func(w *W) { w.setEdge(1, AttrFrom, "a") }},
		{CodeFrom, func(w *W) { w.setEdge(1, AttrFrom, "nope") }},
		{CodeBump, func(w *W) { w.setEdge(1, AttrBump, "false") }},
		{CodeNot, func(w *W) {
			w.edges = append(w.edges, ed(EdgeCause, "btn", "st", AttrNot, "true"))
		}},
		{CodeNot, func(w *W) {
			w.nodes = append(w.nodes, nd("w", KindWait, AttrDelay, "1"))
			w.edges = append(w.edges, ed(EdgeCause, "a", "w", AttrNot, "true"))
		}},
		{CodeCauseTo, func(w *W) { w.edges = append(w.edges, ed(EdgeCause, "a", "src")) }},
		{CodeRest, func(w *W) { w.edges = append(w.edges, ed(EdgeCause, "a", "st")) }},
		{CodeWish, func(w *W) { w.set("src", AttrSubject, "x") }},
		{CodeAuthority, func(w *W) { w.setEdge(0, AttrAuthority, "a") }},
		{CodeAuthority, func(w *W) {
			w.edges = append(w.edges, ed(EdgeWish, "you", "btn", AttrAuthority, "st"))
		}},
		{CodeK, func(w *W) { w.nodes = append(w.nodes, nd("all", KindAll, AttrK, "1")) }},
		{CodeK, func(w *W) {
			w.nodes = append(w.nodes, nd("all", KindAll, AttrK, "2"))
			w.edges = append(w.edges, ed(EdgeCause, "btn", "all"))
		}},
		{CodeSubject, func(w *W) { w.nodes = append(w.nodes, nd("s2", KindSource, AttrSubject, "x")) }},
		{CodeSubject, func(w *W) {
			w.nodes = append(w.nodes, nd("s2", KindSource))
			w.edges = append(w.edges, ed(EdgeCause, "btn", "s2"))
		}},
		{CodeSubject, func(w *W) {
			w.nodes = append(w.nodes, nd("s2", KindSource, AttrSubject, "a b"))
			w.edges = append(w.edges, ed(EdgeCause, "btn", "s2"))
		}},
		{CodeSubject, func(w *W) {
			w.nodes = append(w.nodes, nd("s2", KindSource, AttrSubject, "a@1"))
			w.edges = append(w.edges, ed(EdgeCause, "btn", "s2"))
		}},
		{CodeFeed, func(w *W) { w.edges = append(w.edges, ed(EdgeCause, "btn", "src")) }},
		{CodePrompt, func(w *W) { w.set("a", AttrPrompt, "go") }},
		{CodePrompt, func(w *W) {
			w.edges = append(w.edges, ed(EdgeWish, "you", "btn", AttrAuthority, "a"))
			w.set("a", AttrPrompt, "")
		}},
	}
	for i, c := range cases {
		w := base()
		c.mut(w)
		if !faults(load(w, m1))[c.code] {
			t.Errorf("case %d: want fault %q, got %v", i, c.code, load(w, m1))
		}
	}
}

func TestCheckAccepts(t *testing.T) {
	w := base()
	w.set("a", AttrX, "12.5", AttrZ, "-3")
	w.nodes = append(w.nodes, nd("ext:n_1.a-b", KindThing), nd("s2", KindSource, AttrSubject, "ok"))
	w.edges = append(w.edges, ed(EdgeCause, "clk", "s2"), ed(EdgeWish, "you", "btn", AttrAuthority, "a"))
	w.set("a", AttrPrompt, "go")
	if err := load(w, m1); err != nil {
		t.Fatal(err)
	}
}

// The spaces are UTF-8 for U+00A0, U+2028, U+FEFF and U+3000: JS \s matches them, Go's regexp \s would not.
func TestSubjectKey(t *testing.T) {
	for s, want := range map[string]bool{"a": true, "a-b": true, "": false, "a b": false, "a@1": false, "a\xc2\xa0b": false, "a\xe2\x80\xa8": false, "a\xef\xbb\xbfb": false, "a\xe3\x80\x80": false, "\xc3\xa9": true} {
		if SubjectOK(s) != want {
			t.Errorf("SubjectOK(%q) != %v", s, want)
		}
	}
	type k struct {
		s   string
		sub string
		v   int
		ok  bool
	}
	for _, c := range []k{{"a", "a", 0, true}, {"a@1", "a", 1, true}, {"a@10", "a", 10, true}, {"a@0", "", 0, false}, {"a@01", "", 0, false}, {"a@", "", 0, false}, {"@1", "", 0, false}, {"a@1@2", "", 0, false}, {"a\xc2\xa0@1", "", 0, false}, {"a@99999999999999999999", "a", math.MaxInt, true}} {
		sub, v, ok := ParseKey(c.s)
		if ok != c.ok || ok && (sub != c.sub || v != c.v) {
			t.Errorf("ParseKey(%q) = %q %d %v", c.s, sub, v, ok)
		}
	}
}

func TestJSNum(t *testing.T) {
	for f, want := range map[float64]string{12.5: "12.5", math.Copysign(0, -1): "0", -9: "-9", 1e20: "100000000000000000000", 1e-6: "0.000001", 0.1: "0.1"} {
		if got, ok := JSNum(f); !ok || got != want {
			t.Errorf("JSNum(%v) = %q %v, want %q", f, got, ok, want)
		}
	}
	for _, f := range []float64{math.NaN(), math.Inf(1), math.Inf(-1), 1e21, 1e-7, -1e21} {
		if _, ok := JSNum(f); ok {
			t.Errorf("JSNum(%v) should refuse", f)
		}
	}
}
