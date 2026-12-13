package tick

import (
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// N and E build a node and an edge from key-value attr pairs; build gives each its ord (its index) and a label.
func N(kind, id string, kv ...string) graph.Node {
	return graph.Node{ID: id, Kind: kind, Attrs: pairs(kv)}
}

func E(kind, a, b string, kv ...string) graph.Edge {
	return graph.Edge{Kind: kind, A: a, B: b, Attrs: pairs(kv)}
}

func pairs(kv []string) map[string]string {
	m := map[string]string{}
	for i := 0; i < len(kv); i += 2 {
		m[kv[i]] = kv[i+1]
	}
	return m
}

func build(t *testing.T, ns []graph.Node, es []graph.Edge) *graph.Graph {
	t.Helper()
	for i := range ns {
		a := ns[i].Attrs
		a[AttrOrd], a[AttrX], a[AttrZ] = strconv.Itoa(i), "0", "0"
		if a[AttrLabel] == "" {
			a[AttrLabel] = ns[i].ID
		}
	}
	for i := range es {
		es[i].Attrs[AttrOrd] = strconv.Itoa(i)
	}
	g, err := graph.New(Schema, ns, es)
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func ks(s string) *string { return &s }
func bp(b bool) *bool     { return &b }

// press is a wish on src by a.
func press(key *string) Wish { return Wish{Target: "src", Actor: "a", Key: key} }

func start(g *graph.Graph) Marking {
	return Marking{TickSeconds: 10, Claims: Index(g).Baseline()}
}

// play steps m for ticks, with at[t] as the wishes of tick t, and returns the final marking and the event lines.
func play(g *graph.Graph, m Marking, ticks int, at map[int][]Wish) (Marking, []string) {
	var out []string
	for t := 0; t < ticks; t++ {
		var evs []Event
		m, evs = Step(g, m, at[t], nil)
		for _, e := range evs {
			out = append(out, EventLine(e))
		}
	}
	return m, out
}

func eq(t *testing.T, got, want []string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("got  %q\nwant %q", got, want)
	}
}

// line: a wish-fed source into a queue of 2, then work (room 1, 2 ticks), then done (win).
func line(t *testing.T) *graph.Graph {
	return build(t, []graph.Node{
		N(KindThing, "a"), N(KindSource, "src"), N(KindQueue, "q", AttrCapacity, "2"),
		N(KindThing, "w", AttrCapacity, "1", AttrDelay, "2"), N(KindThing, "done", AttrOutcome, "win"),
	}, []graph.Edge{E(EdgeWish, "a", "src"), E(EdgeFlow, "src", "q"), E(EdgeFlow, "q", "w"), E(EdgeFlow, "w", "done")})
}

func TestSourcesAndRoom(t *testing.T) {
	g := line(t)
	_, got := play(g, start(g), 1, map[int][]Wish{0: {press(ks("7")), press(ks("x@1")), press(nil), press(ks("2"))}})
	eq(t, got, []string{
		"1 1@1 spawned at src by a", "1 2@1 spawned at src by a", "1 7@1 spawned at src by a",
		"1 refused src x@1: a press on a source names a subject",
		"1 1@1 departs src>q", "1 2@1 departs src>q",
	})
	_, got = play(g, start(g), 10, map[int][]Wish{0: {press(nil), press(nil), press(ks("7"))}})
	eq(t, got, []string{
		"1 1@1 spawned at src by a", "1 2@1 spawned at src by a", "1 7@1 spawned at src by a",
		"1 1@1 departs src>q", "1 2@1 departs src>q",
		"2 1@1 at q", "2 2@1 at q", "2 1@1 departs q>w",
		"3 1@1 at w", "3 7@1 departs src>q",
		"4 7@1 at q",
		"5 1@1 departs w>done",
		"6 1@1 at done", "6 1@1 ended win", "6 2@1 departs q>w",
		"7 2@1 at w",
		"9 2@1 departs w>done",
		"10 2@1 at done", "10 2@1 ended win", "10 7@1 departs q>w",
	})
}

func TestReads(t *testing.T) {
	g := line(t)
	w := Index(g)
	m, _ := play(g, start(g), 3, map[int][]Wish{0: {press(nil), press(ks("2"))}})
	var order []string
	for _, i := range w.ParkedOrder(m) {
		order = append(order, i.Subject+"@"+i.At)
	}
	eq(t, order, []string{"2@q", "1@w"})
	if c, ok := Holding(m, "q", "2@1"); !ok || c != (Claim{Node: "q", Key: "2@1", Since: 2}) {
		t.Errorf("holding q 2@1 = %v %v", c, ok)
	}
	if _, ok := Holding(m, "q", "1@1"); ok {
		t.Error("1@1 is not at q")
	}
	if HeldFor(m, "q", "2@1") != 2 || HeldFor(m, "q", "1@1") != 0 {
		t.Error("heldFor")
	}
	if w.Occupancy(m, "q") != 1 || w.Occupancy(m, "w") != 1 {
		t.Error("occupancy")
	}
	if h, _ := w.HeadOf(m, "q"); h.Subject != "2" {
		t.Error("head of q")
	}
	if i := slices.IndexFunc(m.Items, func(i Item) bool { return i.Subject == "1" }); m.Items[i].WaitUntil != 5 {
		t.Errorf("waitUntil %d", m.Items[i].WaitUntil)
	}
	gg := build(t, []graph.Node{N(KindThing, "p"), N(KindThing, "q")},
		[]graph.Edge{E(EdgeFlow, "p", "q", AttrWhen, "x,!y")})
	if got := Terms(&Index(gg).Links[0]); !reflect.DeepEqual(got, []Term{{"x", false}, {"y", true}}) {
		t.Errorf("terms %v", got)
	}
}

func TestStepIsPureAndDeterministic(t *testing.T) {
	g := line(t)
	m, _ := play(g, start(g), 2, map[int][]Wish{0: {press(nil), press(nil)}})
	m.Mem = map[string]int{"k": 1}
	before := Marking{Tick: m.Tick, Seq: m.Seq, TickSeconds: m.TickSeconds, Items: slices.Clone(m.Items),
		Claims: slices.Clone(m.Claims), Fell: slices.Clone(m.Fell), Mem: map[string]int{"k": 1}}
	a, ea := Step(g, m, nil, nil)
	if !reflect.DeepEqual(m, before) {
		t.Error("Step changed its input")
	}
	b, eb := Step(g, m, nil, nil)
	if !reflect.DeepEqual(a, b) || !reflect.DeepEqual(ea, eb) {
		t.Error("same input, different output")
	}
	if a.Seq != m.Seq+len(ea) {
		t.Error("seq")
	}
}

func TestOutcomeEndsItem(t *testing.T) {
	g := line(t)
	m := start(g)
	m.Tick = 5
	m.Items = []Item{{Subject: "101", Version: 1, At: "w>done", Since: 5, Arrive: 6, From: "src"}}
	r, evs := Step(g, m, nil, nil)
	if len(evs) != 2 || EventLine(evs[0]) != "6 101@1 at done" || EventLine(evs[1]) != "6 101@1 ended win" {
		t.Errorf("events %v", evs)
	}
	if want := (Item{Subject: "101", Version: 1, At: "done", Since: 6, From: "src", Ending: "win"}); r.Items[0] != want {
		t.Errorf("item %v", r.Items[0])
	}
	if _, evs = Step(g, r, nil, nil); len(evs) != 0 {
		t.Errorf("an ended item is derived no more: %v", evs)
	}
}

func TestPushAndAgain(t *testing.T) {
	g := line(t)
	_, got := play(g, start(g), 4, map[int][]Wish{0: {press(ks("1"))}, 2: {press(ks("1"))}})
	eq(t, got, []string{
		"1 1@1 spawned at src by a", "1 1@1 departs src>q", "2 1@1 at q", "2 1@1 departs q>w",
		"3 1@2 spawned at src by a", "3 1@2 departs src>q", "3 revoked 1@1: no claims",
		"4 1@2 at q", "4 1@2 departs q>w",
	})
	// one rise per subject per tick, from any source
	two := build(t, []graph.Node{N(KindThing, "a"), N(KindSource, "src"), N(KindSource, "src2"), N(KindQueue, "q")},
		[]graph.Edge{E(EdgeWish, "a", "src"), E(EdgeWish, "a", "src2"), E(EdgeFlow, "src", "q"), E(EdgeFlow, "src2", "q")})
	s2 := press(ks("1"))
	s2.Target = "src2"
	_, got = play(two, start(two), 1, map[int][]Wish{0: {press(ks("1")), press(ks("1")), s2}})
	eq(t, got, []string{
		"1 1@1 spawned at src by a", "1 refused src 1: #1 already rose this tick",
		"1 refused src2 1: #1 already rose this tick", "1 1@1 departs src>q",
	})
	// an ended item is pushed too: a new incarnation, from never changes
	m := start(g)
	m.Tick = 5
	m.Items = []Item{{Subject: "1", Version: 1, At: "done", Since: 4, From: "src", Ending: "win"}}
	r, evs := Step(g, m, []Wish{press(ks("1"))}, nil)
	if EventLine(evs[0]) != "6 1@2 spawned again at src by a" {
		t.Error(EventLine(evs[0]))
	}
	if want := (Item{Subject: "1", Version: 2, At: "src>q", Since: 6, From: "src", Arrive: 7}); r.Items[0] != want {
		t.Errorf("item %v", r.Items[0])
	}
	m.Items[0].Ending = ""
	if _, evs = Step(g, m, []Wish{press(ks("1"))}, nil); evs[0].Again {
		t.Error("a push of a live item is not again")
	}
}

func TestBlockers(t *testing.T) {
	g := line(t)
	w := Index(g)
	m, _ := play(g, start(g), 4, map[int][]Wish{0: {press(nil), press(nil), press(ks("7"))}})
	item := func(s string) Item {
		return m.Items[slices.IndexFunc(m.Items, func(i Item) bool { return i.Subject == s })]
	}
	// Tick 4: 1@1 at work until 5, 2@1 at the queue's head, 7@1 behind it; work is full.
	if got := w.Blockers(m, item("1")); !slices.Equal(got, []Blocker{{T: "until", Tick: 5}}) {
		t.Errorf("1: %v", got)
	}
	if got := w.Blockers(m, item("2")); !slices.Equal(got, []Blocker{{T: "room", Node: "w"}}) {
		t.Errorf("2: %v", got)
	}
	if got := w.Blockers(m, item("7")); !slices.Equal(got, []Blocker{{T: "room", Node: "w"}, {T: "behind", Subject: "2"}}) {
		t.Errorf("7: %v", got)
	}
	stray := Item{Subject: "9", Version: 1, At: "a", Since: 0, From: "src"}
	if got := w.Blockers(Marking{Items: []Item{stray}}, stray); !slices.Equal(got, []Blocker{{T: "none"}}) {
		t.Errorf("stray: %v", got)
	}
	mv, _ := play(g, start(g), 1, map[int][]Wish{0: {press(nil)}})
	if got := w.Blockers(mv, mv.Items[0]); len(got) != 0 {
		t.Errorf("in transit: %v", got)
	}
	// room counts an item that just left w, in transit: w holds nobody, yet the item at q still has no room
	qm := start(g)
	qm.Tick = 3
	qm.Items = []Item{{Subject: "2", Version: 1, At: "q", Since: 1, From: "src"}}
	if got := w.Blockers(qm, qm.Items[0]); len(got) != 0 {
		t.Errorf("w is empty: %v", got)
	}
	qm.Items = append(qm.Items, Item{Subject: "1", Version: 1, At: "w>done", Since: 3, From: "src", Arrive: 4})
	if got := w.Blockers(qm, qm.Items[0]); !slices.Equal(got, []Blocker{{T: "room", Node: "w"}}) {
		t.Errorf("room taken by a departure: %v", got)
	}
}

// A guard term blocks while it is not held at the end of t-1 (a claim since this tick is not yet held), and a
// "!" term while it is.
func TestBlockersTerms(t *testing.T) {
	g := build(t, []graph.Node{N(KindSource, "src"), N(KindThing, "p"), N(KindThing, "done"), N(KindState, "s"), N(KindState, "u")},
		[]graph.Edge{E(EdgeFlow, "src", "p"), E(EdgeFlow, "p", "done", AttrWhen, "s,!u")})
	w := Index(g)
	it := Item{Subject: "1", Version: 1, At: "p", Since: 0, From: "src"}
	m := start(g)
	m.Tick = 3
	m.Items = []Item{it}
	want := func(claims []Claim, fell []string, bl ...Blocker) {
		t.Helper()
		m.Claims, m.Fell = claims, fell
		if got := w.Blockers(m, it); !slices.Equal(got, bl) {
			t.Errorf("claims %v fell %v: got %v want %v", claims, fell, got, bl)
		}
	}
	want(nil, nil, Blocker{T: "term", Node: "s"})
	want([]Claim{{Node: "s", Since: 3}}, nil, Blocker{T: "term", Node: "s"})
	want([]Claim{{Node: "s", Since: 2}}, nil)
	want([]Claim{{Node: "s", Since: 2}, {Node: "u", Since: 1}}, nil, Blocker{T: "term", Node: "u", Not: true})
	want(nil, []string{"s|"})
}

// toy: the owner switches x; g = any(x); l, a state set by g; c counts x's rises (n 2).
func TestStatesAndCounts(t *testing.T) {
	g := build(t, []graph.Node{N(KindState, "x"), N(KindAny, "g"), N(KindState, "l"), N(KindCount, "c", AttrN, "2")},
		[]graph.Edge{E(EdgeCause, "x", "g"), E(EdgeCause, "g", "l"), E(EdgeCause, "x", "c")})
	set := func(target string, on bool) Wish { return Wish{Target: target, Actor: Owner, Set: bp(on)} }
	_, got := play(g, start(g), 10, map[int][]Wish{0: {set("x", true)}, 3: {set("x", false)}, 5: {set("l", false)}, 6: {set("x", true)}})
	eq(t, got, []string{
		"1 x on by owner", "2 g on by x", "3 l on by g", "4 x off by owner", "5 g off by x",
		"6 l off by owner", "7 x on by owner", "8 g on by x", "8 c on by x", "9 l on by g",
	})
}

func TestClock(t *testing.T) {
	g := build(t, []graph.Node{N(KindClock, "argo", AttrPeriod, "3", AttrPhase, "0")}, nil)
	_, got := play(g, start(g), 7, nil)
	eq(t, got, []string{"3 argo on", "4 argo off", "6 argo on", "7 argo off"})
}

func TestSwitchRefusalsAndStableTies(t *testing.T) {
	g := build(t, []graph.Node{N(KindState, "x"), N(KindAny, "g"), N(KindThing, "p")}, []graph.Edge{E(EdgeCause, "x", "g")})
	sw := func(target, actor string, set *bool) Wish { return Wish{Target: target, Actor: actor, Set: set} }
	_, got := play(g, start(g), 1, map[int][]Wish{0: {
		sw("g", Owner, bp(true)), sw("p", Owner, bp(true)), sw("x", Owner, nil),
	}})
	eq(t, got, []string{
		"1 refused g: g is derived; switch a state", "1 refused p: p is not a state",
		"1 refused x: x is a state: say set",
	})
	// an item's state is not the owner's to switch
	fg, fm := fleet(t, false)
	_, got = play(fg, fm, 1, map[int][]Wish{0: {sw("approved", Owner, bp(true))}})
	eq(t, got, []string{"1 refused approved: approved is an item's state"})
	// A tie (same target, actor and key) keeps input order, so refusals come out as given.
	for _, in := range [][]*bool{{bp(true), bp(false)}, {bp(false), bp(true)}} {
		_, evs := Step(g, start(g), []Wish{sw("g", Owner, in[0]), sw("g", Owner, in[1])}, nil)
		if len(evs) != 2 || *evs[0].Wish.Set != *in[0] || *evs[1].Wish.Set != *in[1] {
			t.Errorf("tied wishes reordered: %v", evs)
		}
	}
}

// fleet: you press merge on the item at pr (gated); session has a loose link; approved latches from merge.
func fleet(t *testing.T, loose bool) (*graph.Graph, Marking) {
	es := []graph.Edge{E(EdgeWish, "you", "merge", AttrAuthority, "pr"), E(EdgeWish, "you", "fix", AttrAuthority, "pr"),
		E(EdgeCause, "merge", "approved"), E(EdgeFlow, "pr", "back", AttrWhen, "fix", AttrBump, "true")}
	if loose {
		es = append(es, E(EdgeWish, "session", "merge"))
	}
	g := build(t, []graph.Node{
		N(KindThing, "you"), N(KindThing, "session"), N(KindThing, "pr", AttrLabel, "PR open"), N(KindThing, "back"),
		N(KindThing, "merged", AttrOutcome, "win"), N(KindThing, "build"),
		N(KindButton, "merge", AttrLabel, "verdict MERGE"), N(KindButton, "fix"), N(KindState, "approved"),
	}, es)
	m := start(g)
	m.Items = []Item{
		{Subject: "101", Version: 2, At: "pr", Since: 0, From: "issue"},
		{Subject: "102", Version: 1, At: "build", Since: 0, From: "issue", WaitUntil: 4},
		{Subject: "103", Version: 1, At: "merged", Since: 0, From: "issue", Ending: "win"},
	}
	return g, m
}

func TestButtons(t *testing.T) {
	g, m := fleet(t, false)
	_, got := play(g, m, 3, map[int][]Wish{0: {{Target: "merge", Actor: "you"}}})
	eq(t, got, []string{"1 merge(101@2) on by you", "2 merge(101@2) off", "2 approved(101@2) on by merge"})
	p := func(key *string, actor string) Wish { return Wish{Target: "merge", Actor: actor, Key: key} }
	_, got = play(g, m, 1, map[int][]Wish{0: {
		p(ks("101@1"), "you"), p(ks("101@3"), "you"), p(ks("102"), "you"), p(ks("103"), "you"), p(ks("9"), "you"),
		p(ks("a@b"), "you"), p(ks("a@0"), "you"), p(ks("9999999999999999999999@1"), "you"), p(nil, "session"),
		{Target: "pr", Actor: "you"},
	}})
	eq(t, got, []string{
		"1 refused merge: session cannot press verdict MERGE",
		"1 refused merge 101@1: #101@1 was replaced by @2",
		"1 refused merge 101@3: no item #101@3",
		"1 refused merge 102: #102 is not at PR open",
		"1 refused merge 103: #103 has ended",
		"1 refused merge 9: no item #9",
		"1 refused merge 9999999999999999999999@1: no item #9999999999999999999999@1",
		"1 refused merge a@0: a key is a subject, or subject@version",
		"1 refused merge a@b: a key is a subject, or subject@version",
		"1 refused pr: pr cannot be pressed",
	})
	// a non-ASCII space is a space in a key, as in JS
	_, got = play(g, m, 1, map[int][]Wish{0: {p(ks("a\xc2\xa0b"), "you")}})
	eq(t, got, []string{"1 refused merge a\xc2\xa0b: a key is a subject, or subject@version"})
	// session's loose link has no authority, so its press must name the item
	lg, lm := fleet(t, true)
	_, got = play(lg, lm, 1, map[int][]Wish{0: {p(nil, "session"), p(ks("101"), "session")}})
	eq(t, got, []string{"1 refused merge: a press on verdict MERGE names an item", "1 merge(101@2) on by session"})
	// nothing at the authority, then two items there
	m2 := m
	m2.Items = nil
	_, got = play(g, m2, 1, map[int][]Wish{0: {p(nil, "you")}})
	eq(t, got, []string{"1 refused merge: nothing is at PR open"})
	m2.Items = []Item{{Subject: "b", Version: 1, At: "pr", From: "x"}, {Subject: "a", Version: 1, At: "pr", From: "x"}}
	_, got = play(g, m2, 1, map[int][]Wish{0: {p(nil, "you")}})
	eq(t, got, []string{"1 refused merge: which one: #a or #b?"})
}

func TestWorldButtonTakesNoKey(t *testing.T) {
	g := build(t, []graph.Node{N(KindThing, "you"), N(KindButton, "go"), N(KindState, "s")},
		[]graph.Edge{E(EdgeWish, "you", "go"), E(EdgeCause, "go", "s")})
	_, got := play(g, start(g), 1, map[int][]Wish{0: {{Target: "go", Actor: "you", Key: ks("1")}}})
	eq(t, got, []string{"1 refused go 1: a press on go takes no key"})
}

func TestBumpRevokesAndDropsClaims(t *testing.T) {
	g, m := fleet(t, false)
	m.Tick = 5
	m.Items = []Item{{Subject: "101", Version: 2, At: "pr", Since: 5, From: "issue"}}
	m.Claims = []Claim{{Node: "approved", Key: "101@2", Since: 3}, {Node: "fix", Key: "101@2", Since: 5}}
	r, evs := Step(g, m, []Wish{{Target: "fix", Actor: "you", Key: ks("101")}}, nil)
	var got []string
	for _, e := range evs {
		got = append(got, EventLine(e))
	}
	eq(t, got, []string{"6 101@3 departs pr>back", "6 revoked 101@2: approved(101@2)"})
	if len(r.Claims) != 0 || r.Items[0].Version != 3 || r.Items[0].At != "pr>back" || m.Items[0].Version != 2 {
		t.Errorf("marking %+v", r)
	}
	if !slices.Equal(r.Fell, []string{"approved|101@2", "fix|101@2"}) {
		t.Errorf("fell %v", r.Fell)
	}
}

func TestCauseFedSource(t *testing.T) {
	g := build(t, []graph.Node{N(KindState, "up"), N(KindSource, "page", AttrSubject, "down"), N(KindThing, "out")},
		[]graph.Edge{E(EdgeCause, "up", "page"), E(EdgeFlow, "page", "out")})
	m, got := play(g, start(g), 3, map[int][]Wish{0: {{Target: "up", Actor: Owner, Set: bp(true)}}})
	eq(t, got, []string{"1 up on by owner", "2 down@1 spawned at page by up", "2 down@1 departs page>out", "3 down@1 at out"})
	if len(m.Items) != 1 {
		t.Error("it spawns once while the input holds")
	}
}

func TestWaitAndNotMem(t *testing.T) {
	// w holds once not-s has read lit for 2 ticks; s is switched on at 1 and off at 2 (mem off/s).
	g := build(t, []graph.Node{N(KindState, "s"), N(KindWait, "w", AttrDelay, "2")}, []graph.Edge{E(EdgeCause, "s", "w", AttrNot, "true")})
	_, got := play(g, start(g), 5, map[int][]Wish{0: {{Target: "s", Actor: Owner, Set: bp(true)}}, 1: {{Target: "s", Actor: Owner, Set: bp(false)}}})
	eq(t, got, []string{"1 s on by owner", "2 s off by owner", "2 w off by s", "4 w on by s@2"})
}

func TestRoutingRules(t *testing.T) {
	li := func(id string) *LinkInfo { return &LinkInfo{ID: id} }
	inf := 1 << 62
	sets := [][]option{
		{{li("p>x"), 1}},
		{{li("p>x"), 1}, {li("p>y"), 3}, {li("p>z"), inf}},
		{{li("p>x"), 2}, {li("p>y"), 2}},
		{{li("p>y"), 3}, {li("p>x"), 1}},
		{{li("p>z"), inf}, {li("p>y"), inf}},
	}
	for route, want := range map[string][]string{
		"first-fit":    {"p>x", "p>x", "p>x", "p>y", "p>z"},
		"least-loaded": {"p>x", "p>z", "p>x", "p>y", "p>z"},
	} {
		var got []string
		for _, s := range sets {
			got = append(got, pick(route, s).link.ID)
		}
		eq(t, got, want)
		if !slices.Contains(Routes, route) {
			t.Errorf("Routes lacks %s", route)
		}
	}
}

func routed(t *testing.T, route string, withZ bool) *graph.Graph {
	p := []string{}
	if route != "" {
		p = []string{AttrRoute, route}
	}
	es := []graph.Edge{E(EdgeWish, "you", "src"), E(EdgeFlow, "src", "p"), E(EdgeFlow, "p", "c", AttrWhen, "shut"),
		E(EdgeFlow, "p", "x"), E(EdgeFlow, "p", "y")}
	if withZ {
		es = append(es, E(EdgeFlow, "p", "z"))
	}
	return build(t, []graph.Node{N(KindThing, "you"), N(KindSource, "src"), N(KindState, "shut"), N(KindThing, "p", p...),
		N(KindThing, "c"), N(KindThing, "x", AttrCapacity, "1"), N(KindThing, "y", AttrCapacity, "3"), N(KindThing, "z")}, es)
}

func TestPlacePicksItsRule(t *testing.T) {
	run := func(route string) []string {
		g := routed(t, route, false)
		w := func(k string) Wish { return Wish{Target: "src", Actor: "you", Key: ks(k)} }
		_, lines := play(g, start(g), 3, map[int][]Wish{0: {w("a"), w("b")}})
		return slices.DeleteFunc(lines, func(l string) bool { return !strings.Contains(l, " departs p>") })
	}
	eq(t, run(""), []string{"2 a@1 departs p>x", "2 b@1 departs p>y"})
	eq(t, run("first-fit"), run(""))
	eq(t, run("least-loaded"), []string{"2 a@1 departs p>y", "2 b@1 departs p>y"})
}

func TestPastNamesClosedTerms(t *testing.T) {
	g := routed(t, "least-loaded", true)
	m, _ := Step(g, start(g), []Wish{{Target: "src", Actor: "you"}}, nil)
	_, evs := Step(g, m, nil, nil)
	if len(evs) != 2 || evs[0].T != "arrived" || evs[1].T != "departed" || evs[1].Link != "p>z" ||
		!slices.Equal(evs[1].Past, []string{"shut"}) || len(evs[1].Via) != 0 {
		t.Errorf("%+v", evs)
	}
}

func TestEventLines(t *testing.T) {
	r := func(n string, k string, tick int) Ref { return Ref{Node: n, Key: k, Tick: tick} }
	for _, c := range []struct {
		e    Event
		want string
	}{
		{Event{T: "refused", Tick: 2, Wish: Wish{Target: "down-n1", Actor: "kwatch", Set: bp(true)}, Reason: "frozen"},
			"2 refused down-n1: frozen"},
		{Event{T: "refused", Tick: 14, Wish: Wish{Target: "merge", Actor: "you", Key: ks("101@1")}, Reason: "#101@1 was replaced by @2"},
			"14 refused merge 101@1: #101@1 was replaced by @2"},
		{Event{T: "spawned", Tick: 27, Key: "a@2", At: "src-page", By: r("ac-rule", "", 26), Again: true},
			"27 a@2 spawned again at src-page by ac-rule"},
		{Event{T: "claim", Tick: 3, Node: "quorum", Refs: []Ref{r("down-n1", "", 2), r("down-n2", "", 2)}},
			"3 quorum off by down-n1, down-n2"},
		{Event{T: "claim", Tick: 7, Node: "n", On: true, Refs: []Ref{r("down-n1", "", 2)}}, "7 n on by down-n1@2"},
		{Event{T: "claim", Tick: 23, Node: "chat", Key: "a@1", Refs: []Ref{r("", "a@1", 23)}}, "23 chat(a@1) off by ended"},
		{Event{T: "claim", Tick: 5, Node: "x", Key: "101@1", On: true, Refs: []Ref{r("y", "102@1", 4)}}, "5 x(101@1) on by y(102@1)"},
		{Event{T: "claim", Tick: 13, Node: "merge", Key: "101@1", Refs: []Ref{}}, "13 merge(101@1) off"},
		{Event{T: "departed", Tick: 13, Key: "101@2", Link: "pr>back", Arrive: 14}, "13 101@2 departs pr>back"},
		{Event{T: "revoked", Tick: 13, Subject: "101", Version: 1, Claims: []string{"approved(101@1)", "x(101@1)"}},
			"13 revoked 101@1: approved(101@1), x(101@1)"},
		{Event{T: "revoked", Tick: 27, Subject: "a", Version: 1}, "27 revoked a@1: no claims"},
		{Event{T: "ended", Tick: 21, Key: "a@1", Outcome: "fail"}, "21 a@1 ended fail"},
		{Event{T: "arrived", Tick: 8, Key: "a@1", At: "app"}, "8 a@1 at app"},
	} {
		if got := EventLine(c.e); got != c.want {
			t.Errorf("got %q want %q", got, c.want)
		}
	}
}

func TestOrdIsNumeric(t *testing.T) {
	// 12 nodes whose ids sort against their ord: Index must order by the integer, not the text.
	var ns []graph.Node
	for i := 11; i >= 0; i-- {
		ns = append(ns, N(KindThing, "n"+strconv.Itoa(i)))
	}
	w := Index(build(t, ns, nil))
	for i, n := range w.Nodes {
		if n.ID != "n"+strconv.Itoa(11-i) {
			t.Fatalf("node %d is %s", i, n.ID)
		}
	}
}

// Everyone switches: a non-owner's switch takes and is logged by its actor; the allow hook runs first, before the
// engine's own rules, and its refusal is logged like any other; of the switches that change the state, the last in actor order wins.
func TestAnyActorSwitchesAndAllowHook(t *testing.T) {
	g := build(t, []graph.Node{N(KindState, "x"), N(KindAny, "g")}, []graph.Edge{E(EdgeCause, "x", "g")})
	sw := func(target, actor string, set bool) Wish { return Wish{Target: target, Actor: actor, Set: bp(set)} }
	lines := func(evs []Event) (out []string) {
		for _, e := range evs {
			out = append(out, EventLine(e))
		}
		return
	}
	_, got := play(g, start(g), 1, map[int][]Wish{0: {sw("x", "kwatch", true)}})
	eq(t, got, []string{"1 x on by kwatch"})
	// a switch back to the old value changes nothing: a:on then b:off from off leaves a's switch
	_, evs := Step(g, start(g), []Wish{sw("x", "a", true), sw("x", "b", false)}, nil)
	eq(t, lines(evs), []string{"1 x on by a"})
	// of the switches that change the state, the last in actor order wins
	_, evs = Step(g, start(g), []Wish{sw("x", "b", true), sw("x", "a", false), sw("x", "c", true)}, nil)
	eq(t, lines(evs), []string{"1 x on by c"})
	// allow runs first: it refuses what the engine would also refuse, with its own reason
	deny := func(w Wish) string {
		if w.Actor != Owner {
			return w.Actor + " may not"
		}
		return ""
	}
	_, evs = Step(g, start(g), []Wish{sw("g", "kwatch", true), sw("x", "kwatch", true), sw("x", Owner, true)}, deny)
	eq(t, lines(evs), []string{"1 refused g: kwatch may not", "1 refused x: kwatch may not", "1 x on by owner"})
}
