// Package present is the tick's view of a world, ported from present.ts: the why-chains and the words a status
// line and a card share. It reads the event log, never graph.Walk (A3), and sits under tick's fence: no fmt,
// reflect, encoding/json, regexp or syscall/js.
//
// Order is the main trap against the TS: JS Sets and Maps iterate in insertion order, so every list here is a
// slice with a seen map, and a map is only looked up, never ranged on an output path.
package present

import (
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

// facts is what every read here shares for one call: the indexed world, the marking, the log, and the scope and
// baseline computed once (present.ts Facts).
type facts struct {
	w      *tick.World
	m      tick.Marking
	log    []tick.Event
	scope  map[string]string
	base   map[string]bool
	g      *graph.Graph
	live   []string          // Present only: the keys of the items not ended
	counts map[string][2]int // Present only: countsOf
}

func newFacts(g *graph.Graph, m tick.Marking, log []tick.Event) *facts {
	w := tick.Index(g)
	f := &facts{g: g, w: w, m: m, log: log, scope: w.ScopeOf(), base: map[string]bool{}}
	for _, c := range w.Baseline() {
		f.base[c.Node] = true
	}
	return f
}

// Chip is a key's chip: #101, or #101@2 once its version rose.
func Chip(key string) string { return "#" + strings.TrimSuffix(key, "@1") }

// labeler is labelIn: a Theme's words first, then the node's label, then its id.
func (f *facts) labeler(words map[string]string) func(string) string {
	return func(id string) string {
		if s, ok := words[id]; ok {
			return s
		}
		if n := f.w.Node(id); n != nil && n.Label != "" {
			return n.Label
		}
		return id
	}
}

// claimKey is the key a node's claim is kept under: ” for the world's.
func (f *facts) claimKey(node, k string) string {
	if f.scope[node] == tick.ScopeWorld {
		return ""
	}
	return k
}

func (f *facts) causeIn(id string) []*tick.LinkInfo {
	var out []*tick.LinkInfo
	for i := range f.w.Links {
		if l := &f.w.Links[i]; l.Kind == tick.EdgeCause && l.B == id {
			out = append(out, l)
		}
	}
	return out
}

// isActor says id is the owner or a node a wish link presses from.
func (f *facts) isActor(id string) bool {
	if id == tick.Owner {
		return true
	}
	for _, l := range f.w.Links {
		if l.Kind == tick.EdgeWish && l.A == id {
			return true
		}
	}
	return false
}

// lastClaim is the last claim event of node(k) at or before tick m, in log order.
func (f *facts) lastClaim(node, k string, m int) *tick.Event {
	for i := len(f.log) - 1; i >= 0; i-- {
		if e := &f.log[i]; e.T == "claim" && e.Node == node && e.Key == k && e.Tick <= m {
			return e
		}
	}
	return nil
}

// claimAt is a told node's claim for key at the end of tick: its last claim event at or before then, else the
// baseline (a world claim only). at is that event's tick; ok is false for the baseline.
func (f *facts) claimAt(node, key string, tk int) (on bool, at int, ok bool) {
	if e := f.lastClaim(node, key, tk); e != nil {
		return e.On, e.Tick, true
	}
	return key == "" && f.base[node], 0, false
}

func (f *facts) termOpen(t tick.Term, key string) bool {
	return tick.Lit(f.m, &tick.LinkInfo{A: t.Node, Not: t.Not}, key)
}

func termID(t tick.Term) string {
	if t.Not {
		return "!" + t.Node
	}
	return t.Node
}

func termOf(b tick.Blocker) tick.Term { return tick.Term{Node: b.Node, Not: b.Not} }

// settled is the told nodes on for key once the cause graph settles from now with its timers frozen (present.ts
// settled). back pins terms open: each is held, or not held for a NOT term, and a wait derives as on once all its
// inputs read lit.
// ponytail: a ring that never settles keeps its last pass (as Baseline does).
func (f *facts) settled(key string, back []tick.Term) map[string]bool {
	pin := map[string]bool{}
	for _, t := range back {
		pin[t.Node] = !t.Not
	}
	var told []*tick.NodeInfo
	for i := range f.w.Nodes {
		if n := &f.w.Nodes[i]; tick.Told(n.Kind) {
			told = append(told, n)
		}
	}
	on := map[string]bool{}
	for _, n := range told {
		if v, ok := pin[n.ID]; ok {
			if v {
				on[n.ID] = true
			}
		} else if _, h := tick.Holding(f.m, n.ID, key); h {
			on[n.ID] = true
		}
	}
	for pass := 0; pass <= len(told); pass++ {
		was := tick.Marking{Items: f.m.Items}
		for _, n := range told { // node order; Holding does not depend on it
			if on[n.ID] {
				was.Claims = append(was.Claims, tick.Claim{Node: n.ID, Key: key})
			}
		}
		next := map[string]bool{}
		for _, n := range told {
			ins := f.causeIn(n.ID)
			lits := 0
			for _, l := range ins {
				if tick.Lit(was, l, key) {
					lits++
				}
			}
			if pinned, ok := pin[n.ID]; ok {
				if pinned {
					next[n.ID] = true
				}
			} else if n.Kind == tick.KindAny || n.Kind == tick.KindAll || (n.Kind == tick.KindWait && len(pin) > 0) {
				if len(ins) > 0 && lits >= f.w.NeedOf(n) {
					next[n.ID] = true
				}
			} else if n.Kind == tick.KindState {
				if on[n.ID] || lits > 0 {
					next[n.ID] = true
				}
			} else if on[n.ID] {
				next[n.ID] = true
			}
		}
		same := len(next) == len(on)
		for id := range next {
			same = same && on[id]
		}
		on = next
		if same {
			break
		}
	}
	return on
}

// restsAtEnd: an item with no way out stays where it is while the way in would still take it.
func (f *facts) restsAtEnd(i tick.Item) bool {
	if len(f.w.WaysOut(i)) > 0 {
		return false
	}
	key := tick.KeyOf(i)
	in := false
	for _, l := range f.w.Links {
		if l.Kind != tick.EdgeFlow || l.B != i.At {
			continue
		}
		in = true
		all := true
		for _, r := range tick.Terms(&l) {
			all = all && f.termOpen(r, key)
		}
		if all {
			return true
		}
	}
	return !in
}

// amberOf is R15, resting is not waiting: the blockers that make a parked item amber (present.ts amberOf has the
// whole reasoning). Empty for an item that rests or is not parked.
func (f *facts) amberOf(i tick.Item) []tick.Blocker {
	key := tick.KeyOf(i)
	var open map[string]bool
	fell := func(t tick.Term) bool { return f.base[t.Node] != t.Not }
	due := func(t tick.Term) bool {
		if fell(t) {
			return true
		}
		if open == nil {
			open = f.settled(key, nil)
		}
		return open[t.Node] != t.Not
	}
	bs := f.w.Blockers(f.m, i)
	closed := map[string]bool{}
	for _, b := range bs {
		if b.T == "term" {
			closed[termID(termOf(b))] = true
		}
	}
	waitedOn := func(rs []tick.Term) bool {
		var shut, back []tick.Term
		for _, r := range rs {
			if closed[termID(r)] {
				shut = append(shut, r)
				if fell(r) {
					back = append(back, r)
				}
			}
		}
		every := true
		for _, r := range shut {
			every = every && due(r)
		}
		if every {
			return true
		}
		if len(back) == 0 {
			return false
		}
		then := f.settled(key, back)
		for _, r := range shut {
			if !due(r) && then[r.Node] == r.Not {
				return false
			}
		}
		return true
	}
	waited := map[string]bool{}
	for _, l := range f.w.WaysOut(i) {
		if rs := tick.Terms(l); waitedOn(rs) {
			for _, r := range rs {
				waited[termID(r)] = true
			}
		}
	}
	var out []tick.Blocker
	for _, b := range bs {
		if b.T == "none" {
			if !f.restsAtEnd(i) {
				out = append(out, b)
			}
		} else if b.T != "term" || (waited[termID(termOf(b))] && due(termOf(b))) {
			out = append(out, b)
		}
	}
	return out
}

// notInput is the input a term on node reads as: S, when node is a When whose one cause input is a NOT link from
// S and their facts agree under holds. The term then reads as S with its sense flipped.
func (f *facts) notInput(node string, holds func(string) bool) (string, bool) {
	ins := f.causeIn(node)
	w := f.w.Node(node)
	if len(ins) == 1 && ins[0].Not && w != nil && isWhen(w.Kind) && holds(ins[0].A) != holds(node) {
		return ins[0].A, true
	}
	return "", false
}

func isWhen(kind string) bool { form, _ := tick.Form(kind); return form == "When" }

// blockerText is a blocker in words for a why-chain line, name mapping a node id.
func blockerText(b tick.Blocker, name func(string) string) string {
	switch b.T {
	case "term":
		if b.Not {
			return "not " + name(b.Node)
		}
		return name(b.Node)
	case "room":
		return "room in " + name(b.Node)
	case "until":
		return "until " + itoa(b.Tick)
	case "behind":
... (+99 lines) [see remaining: rtk proxy git show HEAD:tick/present/facts.go | tail -n +306]