package tick

import (
	"slices"
	"strings"
)

// cell is what one claim machine reads: its node, key and cause inputs, its claim at t-1, and the tick (through s).
type cell struct {
	s    *tickRun
	n    *NodeInfo
	key  string
	ins  []*LinkInfo
	was  Claim
	held bool // on at t-1
}

// kind is one node kind as data: how its claim moves, and which form of wish reaches it past gateTarget. A new kind
// is one row here; Step never asks which kind a node is. Read kinds only from ingest, claim, route and revoke.
type kind struct {
	next      func(c cell) (on bool, by []Ref) // nil: holds no claim
	gates     []gate                           // after commonGates; nil: no wish reaches it past gateTarget
	effect    func(s *tickRun, a *attempt)     // what a wish that passed its gates does; nil for kinds no wish reaches
	momentary bool                             // its claims are not listed in a revocation (button)
	fifo      bool                             // releases its head only (queue)
}

var kinds = map[string]kind{
	KindButton: {next: nextButton, gates: buttonGates, effect: effectPress, momentary: true},
	KindClock:  {next: nextClock},
	KindState:  {next: nextLatch, gates: switchGates, effect: effectSwitch},
	KindAny:    {next: nextGate},
	KindAll:    {next: nextGate},
	KindWait:   {next: nextWait},
	KindCount:  {next: nextCount},
	KindSource: {gates: sourceGates, effect: effectRise},
	KindThing:  {},
	KindQueue:  {fifo: true},
}

// claim runs one machine per told node and key live in m (t-1), node then key: an ended key resets, else next decides.
func (s *tickRun) claim() {
	for ni := range s.w.Nodes {
		n := &s.w.Nodes[ni]
		if !Told(n.Kind) {
			continue
		}
		ins := s.w.CauseIn(n.ID)
		ks := s.keys
		if s.scope[n.ID] == ScopeWorld {
			ks = []string{""}
		}
		for _, key := range ks {
			c := cell{s: s, n: n, key: key, ins: ins}
			c.was, c.held = s.before[n.ID+"|"+key]
			claimStep(c, kinds[n.Kind])
		}
	}
}

// claimStep moves one machine: an ended key resets (a claim-off event when it held), else next decides. It owns
// since (kept while on) and appends a claim event when on changes.
func claimStep(c cell, k kind) {
	s := c.s
	if s.in.ended[c.key] {
		if c.held {
			s.events = append(s.events, Event{T: "claim", Tick: s.t, Node: c.n.ID, Key: c.key, Refs: []Ref{{Key: c.key, Tick: s.t}}})
		}
		return
	}
	on, by := k.next(c)
	if on {
		since := s.t
		if c.held {
			since = c.was.Since
		}
		s.claims = append(s.claims, Claim{Node: c.n.ID, Key: c.key, Since: since})
	}
	if on != c.held {
		s.events = append(s.events, Event{T: "claim", Tick: s.t, Node: c.n.ID, Key: c.key, On: on, Refs: nonNil(by)})
	}
}

// nextButton: on iff the button's key was granted a press, by the actor whose press was granted first.
func nextButton(c cell) (bool, []Ref) {
	who, ok := c.s.in.presses[c.n.ID+"|"+c.key]
	if !ok {
		return false, nil
	}
	return true, []Ref{c.s.actor(who)}
}

// nextClock: on iff the tick falls on its phase, every period.
func nextClock(c cell) (bool, []Ref) {
	return c.n.Period != 0 && c.s.t%c.n.Period == c.n.Phase, nil
}

// nextLatch: R4a. The owner's switch wins; else a claim held at t-1 latches; else a set input held.
func nextLatch(c cell) (bool, []Ref) {
	if sw, ok := c.s.in.switches[c.n.ID]; ok {
		return sw.on, []Ref{c.s.actor(sw.actor)}
	}
	if c.held {
		return true, nil
	}
	var by []Ref
	for _, l := range c.ins {
		if _, ok := Holding(c.s.m, l.A, c.key); ok {
			by = append(by, c.s.ref(l.A, c.key, c.s.t-1))
		}
	}
	return len(by) > 0, by
}

// nextGate: any/all. On when enough inputs read lit; by the inputs that moved, else those agreeing.
func nextGate(c cell) (bool, []Ref) {
	var moved, litIns []*LinkInfo
	for _, l := range c.ins {
		if Lit(c.s.m, l, c.key) {
			litIns = append(litIns, l)
		}
		if c.s.changed(l.A, c.key) {
			moved = append(moved, l)
		}
	}
	on := len(c.ins) > 0 && len(litIns) >= c.s.w.NeedOf(c.n)
	src := moved
	if len(moved) == 0 {
		for _, l := range c.ins {
			if Lit(c.s.m, l, c.key) == on {
				src = append(src, l)
			}
		}
	}
	var by []Ref
	for _, l := range src {
		by = append(by, c.s.ref(l.A, c.key, c.s.t-1))
	}
	return on, by
}

// nextWait: R8. Every input read lit at t-1 for delay ticks (LitFor). On: by the input lit last, at the tick it
// began; off: by the inputs that do not read lit.
func nextWait(c cell) (bool, []Ref) {
	lits := make([]int, len(c.ins))
	on := len(c.ins) > 0
	for i, l := range c.ins {
		lits[i] = c.s.w.LitFor(c.s.m, l, c.key)
		on = on && lits[i] >= c.n.Delay
	}
	if on {
		i := slices.Index(lits, slices.Min(lits))
		tick := 0
		if lits[i] != litInf {
			tick = c.s.m.Tick - lits[i] + 1
		}
		return true, []Ref{c.s.ref(c.ins[i].A, c.key, tick)}
	}
	var by []Ref
	for i, l := range c.ins {
		if lits[i] == 0 {
			by = append(by, c.s.ref(l.A, c.key, c.s.t-1))
		}
	}
	return false, by
}

// nextCount: the nth rise of its inputs, per subject; the count lives in s.mem["node|subject"], so a pushed key
// keeps its subject's count.
func nextCount(c cell) (bool, []Ref) {
	var up *LinkInfo
	for _, l := range c.ins {
		if Rose(c.s.m, l.A, c.s.claimKey(l.A, c.key)) {
			up = l
			break
		}
	}
	subject, _, _ := strings.Cut(c.key, "@")
	mk := c.n.ID + "|" + subject
	var by []Ref
	if up != nil {
		c.s.mem[mk]++
		by = []Ref{c.s.ref(up.A, c.key, c.s.t-1)}
	}
	return c.s.mem[mk] >= c.n.N, by
}
