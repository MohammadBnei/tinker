package tick

import (
	"cmp"
	"math"
	"slices"
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// Scope values, as ScopeOf infers them.
const (
	ScopeWorld = "world"
	ScopeItem  = "item"
)

// Owner is the reserved actor that switches states (world.ts OWNER).
const Owner = "owner"

// litInf is the Infinity of litFor: a told fact of the first world has held for any delay.
const litInf = math.MaxInt

// NodeInfo is a node with its attrs parsed. Absent numeric attrs read 0 and their Has flag false.
type NodeInfo struct {
	ID, Kind, Label, Outcome, Subject, Route, Start string
	Capacity, Delay, K, Period, Phase, N            int
	HasCap, HasDelay, HasK                          bool
}

// LinkInfo is an edge with its attrs parsed and its v5 id derived: flow a>b, cause a~b, wish a!b.
type LinkInfo struct {
	ID, Kind, A, B, From, Authority string
	When                            []string
	Bump, Not                       bool
}

// World is the graph read the way v5 reads it: nodes and links in ord order. Rebuilt per Step.
// ponytail: rebuilt per Step, O(n+e); cache per *graph.Graph if a big hall world shows it.
type World struct {
	Nodes []NodeInfo
	Links []LinkInfo
	at    map[string]int // node id -> index in Nodes; lookups only, never iterated
}

// ordOf reads the ord attr as an integer; Check (not here) refuses what does not parse.
func ordOf(m map[string]string) int {
	n, _ := strconv.Atoi(m[AttrOrd])
	return n
}

func num(m map[string]string, k string) (int, bool) {
	v, ok := m[k]
	n, _ := strconv.Atoi(v)
	return n, ok
}

// Index reads g into a World: nodes and edges ordered by their ord attr (ties keep graph's order).
func Index(g *graph.Graph) *World {
	ns := slices.Clone(g.Nodes())
	slices.SortStableFunc(ns, func(a, b graph.Node) int { return cmp.Compare(ordOf(a.Attrs), ordOf(b.Attrs)) })
	es := slices.Clone(g.Edges())
	slices.SortStableFunc(es, func(a, b graph.Edge) int { return cmp.Compare(ordOf(a.Attrs), ordOf(b.Attrs)) })
	w := &World{at: make(map[string]int, len(ns))}
	for i, n := range ns {
		x := NodeInfo{ID: n.ID, Kind: n.Kind, Label: n.Attrs[AttrLabel], Outcome: n.Attrs[AttrOutcome],
			Subject: n.Attrs[AttrSubject], Route: n.Attrs[AttrRoute], Start: n.Attrs[AttrStart]}
		x.Capacity, x.HasCap = num(n.Attrs, AttrCapacity)
		x.Delay, x.HasDelay = num(n.Attrs, AttrDelay)
		x.K, x.HasK = num(n.Attrs, AttrK)
		x.Period, _ = num(n.Attrs, AttrPeriod)
		x.Phase, _ = num(n.Attrs, AttrPhase)
		x.N, _ = num(n.Attrs, AttrN)
		w.Nodes = append(w.Nodes, x)
		w.at[n.ID] = i
	}
	for _, e := range es {
		l := LinkInfo{Kind: e.Kind, A: e.A, B: e.B, From: e.Attrs[AttrFrom], Authority: e.Attrs[AttrAuthority],
			Bump: e.Attrs[AttrBump] == "true", Not: e.Attrs[AttrNot] == "true"}
		sep := ">"
		switch e.Kind {
		case EdgeCause:
			sep = "~"
		case EdgeWish:
			sep = "!"
		}
		l.ID = e.A + sep + e.B
		if s := e.Attrs[AttrWhen]; s != "" {
			l.When = strings.Split(s, ",")
		}
		w.Links = append(w.Links, l)
	}
	return w
}

// Node returns the node with this id, or nil.
func (w *World) Node(id string) *NodeInfo {
	if i, ok := w.at[id]; ok {
		return &w.Nodes[i]
	}
	return nil
}

// KeyOf is an item's key, subject@version.
func KeyOf(i Item) string { return i.Subject + "@" + strconv.Itoa(i.Version) }

func isWhen(kind string) bool {
	switch kind {
	case KindButton, KindAny, KindAll, KindClock, KindCount, KindWait:
		return true
	}
	return false
}

// Told says whether a kind keeps its claims in the Marking: every When and every state.
func Told(kind string) bool { return isWhen(kind) || kind == KindState }

func holdsItems(kind string) bool {
	return kind == KindThing || kind == KindSource || kind == KindQueue
}

// ScopeOf infers each node's scope (R3): places, sources, queues and gated buttons are item; a clock, an
// ungated button and a state with no inputs are world; any other node is item when one of its cause inputs is.
func (w *World) ScopeOf() map[string]string {
	scope := make(map[string]string, len(w.Nodes))
	gated := map[string]bool{}
	for _, l := range w.Links {
		if l.Kind == EdgeWish && l.Authority != "" {
			gated[l.B] = true
		}
	}
	fixed := func(k string) bool { return holdsItems(k) || k == KindButton || k == KindSource || k == KindClock }
	for _, n := range w.Nodes {
		scope[n.ID] = ScopeWorld
		if holdsItems(n.Kind) || (n.Kind == KindButton && gated[n.ID]) {
			scope[n.ID] = ScopeItem
		}
	}
	for changed := true; changed; {
		changed = false
		for _, n := range w.Nodes {
			if fixed(n.Kind) || scope[n.ID] == ScopeItem {
				continue
			}
			for _, l := range w.Links {
				if l.Kind == EdgeCause && l.B == n.ID && scope[l.A] == ScopeItem {
					scope[n.ID] = ScopeItem
					changed = true
					break
				}
			}
		}
	}
	return scope
}

// causeIn lists the cause links into id, in link order.
func (w *World) causeIn(id string) []*LinkInfo {
	var out []*LinkInfo
	for i := range w.Links {
		if l := &w.Links[i]; l.Kind == EdgeCause && l.B == id {
			out = append(out, l)
		}
	}
	return out
}

// Baseline is the first world's claims (R4): the fixpoint of the cause graph with every button and clock off,
// every state off but those that start on, and no items. Only world Whens and start-on states can hold.
// ponytail: a ring that never settles keeps its last pass (pass count nodes+1), as world.ts does.
func (w *World) Baseline() []Claim {
	scope := w.ScopeOf()
	var starts []string
	for _, n := range w.Nodes {
		if n.Start == "on" {
			starts = append(starts, n.ID)
		}
	}
	on := map[string]bool{}
	for _, s := range starts {
		on[s] = true
	}
	for pass := 0; pass <= len(w.Nodes); pass++ {
		next := map[string]bool{}
		for _, s := range starts {
			next[s] = true
		}
		var was Marking
		for _, n := range w.Nodes {
			if on[n.ID] {
				was.Claims = append(was.Claims, Claim{Node: n.ID})
			}
		}
		for i := range w.Nodes {
			n := &w.Nodes[i]
			if scope[n.ID] != ScopeWorld || !isWhen(n.Kind) {
				continue
			}
			ins := w.causeIn(n.ID)
			need, lit := w.NeedOf(n), 0
			for _, l := range ins {
				if Lit(was, l, "") {
					lit++
				}
			}
			if len(ins) > 0 && need > 0 && lit >= need {
				next[n.ID] = true
			}
		}
		settled := len(next) == len(on)
		for id := range next {
			settled = settled && on[id]
		}
		on = next
		if settled {
			break
		}
	}
	out := []Claim{}
	for _, n := range w.Nodes {
		if on[n.ID] {
			out = append(out, Claim{Node: n.ID})
		}
	}
	return out
}

// parked lists the indices of the items parked at a node and not ended, in Route's try order: since, then key.
func (w *World) parked(items []Item) []int {
	var ix []int
	for i, it := range items {
		if _, ok := w.at[it.At]; ok && it.Arrive == 0 && it.Ending == "" {
			ix = append(ix, i)
		}
	}
	slices.SortStableFunc(ix, func(a, b int) int {
		return cmp.Or(items[a].Since-items[b].Since, strings.Compare(KeyOf(items[a]), KeyOf(items[b])))
	})
	return ix
}

// head is the index of the item a queue releases next: the first in try order parked at at, or -1.
func (w *World) head(items []Item, at string) int {
	for _, i := range w.parked(items) {
		if items[i].At == at {
			return i
		}
	}
	return -1
}

// ParkedOrder is the items parked at a node at the end of the tick, not ended, in Route's try order.
func (w *World) ParkedOrder(m Marking) []Item {
	var out []Item
	for _, i := range w.parked(m.Items) {
		out = append(out, m.Items[i])
	}
	return out
}

// parkedAt is ParkedOrder filtered to one node.
func (w *World) parkedAt(m Marking, at string) []Item {
	var out []Item
	for _, i := range w.ParkedOrder(m) {
		if i.At == at {
			out = append(out, i)
		}
	}
	return out
}

// HeadOf is the item a queue releases next (FIFO).
func (w *World) HeadOf(m Marking, at string) (Item, bool) {
	if i := w.head(m.Items, at); i >= 0 {
		return m.Items[i], true
	}
	return Item{}, false
}

// Holding is what node holds for key at the end of the tick: its told claim (a world node's "" claim serves
// every key), or, for a place, the item of that key parked there.
func Holding(m Marking, node, key string) (Claim, bool) {
	for _, c := range m.Claims {
		if c.Node == node && (c.Key == key || c.Key == "") {
			return c, true
		}
	}
	for _, i := range m.Items {
		if i.At == node && KeyOf(i) == key && i.Arrive == 0 && i.Ending == "" {
			return Claim{Node: node, Key: key, Since: i.Since}, true
		}
	}
	return Claim{}, false
}

// Lit says a cause link reads true for key: its input holds (a not link: it does not).
func Lit(m Marking, l *LinkInfo, key string) bool {
	_, ok := Holding(m, l.A, key)
	return ok != l.Not
}

// NeedOf is how many of its cause inputs a When needs lit: any 1, all its k (else every input), a wait every one.
func (w *World) NeedOf(n *NodeInfo) int {
	switch n.Kind {
	case KindAny:
		return 1
	case KindAll:
		if n.HasK {
			return n.K
		}
		return len(w.causeIn(n.ID))
	case KindWait:
		return len(w.causeIn(n.ID))
	}
	return 0
}

// Switchable says the owner may switch id (R6): a state that is the world's, not an item's.
func (w *World) Switchable(id string, scope map[string]string) bool {
	n := w.Node(id)
	return n != nil && n.Kind == KindState && scope[id] == ScopeWorld
}

// HeldFor is how many ticks node(key) has held, the tick included; 0 when it does not hold.
func HeldFor(m Marking, node, key string) int {
	if c, ok := Holding(m, node, key); ok {
		return m.Tick - c.Since + 1
	}
	return 0
}

// LitFor is how many ticks the cause link l has read lit for key, the tick included; 0 when it does not (R8).
// A plain input counts from its claim's since; a not input from the tick its node fell (Mem "off/<node>"). A told
// fact of the first world (since 0) has held for any delay: litInf.
func (w *World) LitFor(m Marking, l *LinkInfo, key string) int {
	if !Lit(m, l, key) {
		return 0
	}
	var since int
	if l.Not {
		since = m.Mem["off/"+l.A]
	} else {
		c, _ := Holding(m, l.A, key)
		since = c.Since
	}
	if a := w.Node(l.A); since == 0 && a != nil && Told(a.Kind) {
		return litInf
	}
	return m.Tick - since + 1
}

// Rose says node(key) went on in the step that made m: it holds with since == m.Tick. The first world has no rise.
func Rose(m Marking, node, key string) bool {
	c, ok := Holding(m, node, key)
	return m.Tick > 0 && ok && c.Since == m.Tick
}

func (w *World) occupancy(items []Item, node string) int {
	into := map[string]bool{}
	for _, l := range w.Links {
		if l.Kind == EdgeFlow && l.B == node {
			into[l.ID] = true
		}
	}
	n := 0
	for _, i := range items {
		if i.Ending == "" && (i.At == node || into[i.At]) {
			n++
		}
	}
	return n
}

// Occupancy is the room a capacity counts (R9): the items parked at node and those in transit to it.
func (w *World) Occupancy(m Marking, node string) int { return w.occupancy(m.Items, node) }

// Term is one guard term of a flow: node holds, or (Not) does not.
type Term struct {
	Node string
	Not  bool
}

// Terms is a flow's guard terms as Route reads them (ruleOf).
func Terms(l *LinkInfo) []Term {
	out := make([]Term, 0, len(l.When))
	for _, x := range l.When {
		if strings.HasPrefix(x, "!") {
			out = append(out, Term{x[1:], true})
		} else {
			out = append(out, Term{x, false})
		}
	}
	return out
}

// WaysOut lists the out-flows that are a way out for item from where it is: a from that excludes it is not (R11).
func (w *World) WaysOut(item Item) []*LinkInfo {
	var out []*LinkInfo
	for i := range w.Links {
		if l := &w.Links[i]; l.Kind == EdgeFlow && l.A == item.At && (l.From == "" || l.From == item.From) {
			out = append(out, l)
		}
	}
	return out
}

// Blocker is one reason a parked item stays (R14). T is term (Node, Not), room (Node), until (Tick),
// behind (Subject) or none.
type Blocker struct {
	T       string
	Node    string
	Not     bool
	Tick    int
	Subject string
}

// Blockers is why a parked item did not leave in the last Route, read as that Route read it (R14): the claims at
// the end of t-1 and the room left once it had run. Empty for an item that is not parked.
// ponytail: room is the room left after the whole Route (as world.ts); the exact count needs Route's try log.
func (w *World) Blockers(m Marking, item Item) []Blocker {
	if !slices.ContainsFunc(w.ParkedOrder(m), func(i Item) bool { return i.Subject == item.Subject }) {
		return nil
	}
	scope := w.ScopeOf()
	key := KeyOf(item)
	// held at the end of t-1: on before this tick, or went off in it. The first world is read as it is.
	held := func(node string) bool {
		k := key
		if scope[node] == ScopeWorld {
			k = ""
		}
		for _, c := range m.Claims {
			if c.Node == node && c.Key == k && (c.Since < m.Tick || m.Tick == 0) {
				return true
			}
		}
		return slices.Contains(m.Fell, node+"|"+k)
	}
	// the items in transit are the ones that departed in the last Route: add back those that left node.
	left := func(node string) int {
		n := 0
		for _, i := range m.Items {
			if i.Arrive == 0 {
				continue
			}
			for _, l := range w.Links {
				if l.ID == i.At && l.A == node {
					n++
					break
				}
			}
		}
		return n
	}
	var out []Blocker
	seen := map[string]bool{}
	add := func(b Blocker, id string) {
		if !seen[id] {
			out = append(out, b)
		}
		seen[id] = true
	}
	ways := w.WaysOut(item)
	for _, l := range ways {
		for _, r := range Terms(l) {
			if held(r.Node) == r.Not {
				bang := ""
				if r.Not {
					bang = "!"
				}
				add(Blocker{T: "term", Node: r.Node, Not: r.Not}, bang+r.Node)
			}
		}
		if n := w.Node(l.B); n != nil && n.HasCap && n.Capacity-w.Occupancy(m, l.B)-left(l.B) <= 0 {
			add(Blocker{T: "room", Node: l.B}, "room "+l.B)
		}
	}
	if item.WaitUntil > m.Tick {
		out = append(out, Blocker{T: "until", Tick: item.WaitUntil})
	}
	if n := w.Node(item.At); n != nil && n.Kind == KindQueue {
		if h, _ := w.HeadOf(m, item.At); h.Subject != item.Subject {
			out = append(out, Blocker{T: "behind", Subject: h.Subject})
		}
	}
	if len(ways) == 0 {
		out = append(out, Blocker{T: "none"})
	}
	return out
}
