package tick

import (
	"maps"
	"slices"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// inputs is what one tick feeds its machines beside m: the presses and switches Ingest granted, and the keys that
// ended in Arrive (a key that ends at t drops its claims at t).
type inputs struct {
	presses  map[string]string   // "button|key" -> the actor whose press was granted (first in wish order)
	switches map[string]switchIn // state -> the owner's switch, when it differs from t-1 (the last differing in wish order is credited)
	ended    map[string]bool     // keys that ended in Arrive
}

// switchIn is one state's switch this tick: the value it was set to and the actor who set it.
type switchIn struct {
	on    bool
	actor string
}

// arbiter is the only within-tick state the machines compete for, settled in the log's order.
type arbiter struct {
	room   map[string]int  // capped node -> room left (R9); filled at the start of route, from items after Arrive
	risen  map[string]bool // one rise per subject per tick, from any source
	raised map[string]int  // subject -> version before its first raise (R12 revokes it)
}

// tickRun is one Step: the read-only past (m), the world and its scope, this tick's inputs, and what the machines
// produce. Route and Revoke still run inline over these fields; the rest of Step is a method.
type tickRun struct {
	w      *World
	m      Marking
	t      int
	scope  map[string]string
	allow  Allow
	items  []Item
	events []Event
	arb    arbiter
	in     inputs
	claims []Claim
	mem    map[string]int

	keys   []string
	before map[string]Claim
	fell   map[string]bool
}

// begin builds the tick's state: the read-only past copied out of m, and the inputs and outputs still empty.
func begin(g *graph.Graph, m Marking, allow Allow) *tickRun {
	w := Index(g)
	s := &tickRun{
		w: w, m: m, t: m.Tick + 1, scope: w.ScopeOf(), allow: allow,
		items: slices.Clone(m.Items),
		arb:   arbiter{room: map[string]int{}, risen: map[string]bool{}, raised: map[string]int{}},
		in:    inputs{presses: map[string]string{}, switches: map[string]switchIn{}, ended: map[string]bool{}},
		mem:   map[string]int{}, before: map[string]Claim{}, fell: map[string]bool{},
	}
	maps.Copy(s.mem, m.Mem)
	for _, f := range m.Fell {
		s.fell[f] = true
	}
	for _, c := range m.Claims {
		s.before[c.Node+"|"+c.Key] = c
	}
	for _, i := range m.Items {
		if i.Ending == "" {
			s.keys = append(s.keys, KeyOf(i))
		}
	}
	slices.Sort(s.keys)
	return s
}

// label is a node's label, or its id when the node is gone.
func (s *tickRun) label(id string) string {
	if n := s.w.Node(id); n != nil {
		return n.Label
	}
	return id
}

// actor names a node as the cause of an event at the end of t-1.
func (s *tickRun) actor(id string) Ref { return Ref{Node: id, Tick: s.t - 1} }

// raise bumps an item's version, remembering the version it first rose from (Revoke reads it).
func (s *tickRun) raise(it *Item) {
	if _, ok := s.arb.raised[it.Subject]; !ok {
		s.arb.raised[it.Subject] = it.Version
	}
	it.Version++
}

// rise at a source (R10): a subject with no item spawns at version 1; one with an item is pushed: its next version
// comes back to the source and its ending is cleared (from never changes).
func (s *tickRun) rise(source, subject string, by Ref) {
	s.arb.risen[subject] = true
	ix := slices.IndexFunc(s.items, func(i Item) bool { return i.Subject == subject })
	again := ix >= 0 && s.items[ix].Ending != ""
	if ix < 0 {
		s.items = append(s.items, Item{Subject: subject, Version: 1, At: source, Since: s.t, From: source})
		ix = len(s.items) - 1
	} else {
		it := &s.items[ix]
		s.raise(it)
		it.At, it.Since, it.Arrive, it.WaitUntil, it.Ending = source, s.t, 0, 0, ""
	}
	s.events = append(s.events, Event{T: "spawned", Tick: s.t, Key: KeyOf(s.items[ix]), At: source, By: by, Again: again})
}

// claimKey is the key a claim of node is held under: a world node's claims are its own, whatever key is asked.
func (s *tickRun) claimKey(node, key string) string {
	if s.scope[node] == ScopeWorld {
		return ""
	}
	return key
}

// ref names a cause node as a claim's cause, at the key the claim is held under.
func (s *tickRun) ref(node, key string, tick int) Ref {
	return Ref{Node: node, Key: s.claimKey(node, key), Tick: tick}
}

// changed: the input's claim switched at t-1, on (it rose) or off (it fell).
// ponytail: a place input that emptied is not in Fell (told claims only); no preset feeds a place into a gate.
func (s *tickRun) changed(node, key string) bool {
	k := s.claimKey(node, key)
	return Rose(s.m, node, k) || s.fell[node+"|"+k]
}

// causeRises spawns or pushes at the cause-fed sources whose input rose at t-1, in node order; the cause is the
// first input in cause-link order that rose. A rule that keeps holding never rises again, so it spawns once.
// ponytail: a cause-fed rise has no wish to refuse; a subject that already rose this tick skips it silently.
func (s *tickRun) causeRises() {
	for i := range s.w.Nodes {
		n := &s.w.Nodes[i]
		if n.Subject == "" {
			continue
		}
		for _, l := range s.w.CauseIn(n.ID) {
			if Rose(s.m, l.A, "") {
				if !s.arb.risen[n.Subject] {
					s.rise(n.ID, n.Subject, Ref{Node: l.A, Tick: s.t - 1})
				}
				break
			}
		}
	}
}

// arrive moves the items due at t, in key order: a delay place sets their timer, an outcome ends them.
func (s *tickRun) arrive() {
	byKey := make([]int, len(s.items))
	for i := range byKey {
		byKey[i] = i
	}
	slices.SortStableFunc(byKey, func(a, b int) int { return strings.Compare(KeyOf(s.items[a]), KeyOf(s.items[b])) })
	for _, ix := range byKey {
		i := &s.items[ix]
		if i.Arrive != s.t {
			continue
		}
		var to *NodeInfo
		for _, l := range s.w.Links {
			if l.ID == i.At {
				to = s.w.Node(l.B)
				break
			}
		}
		i.At, i.Since, i.Arrive = to.ID, s.t, 0
		if to.HasDelay {
			i.WaitUntil = s.t + to.Delay
		}
		s.events = append(s.events, Event{T: "arrived", Tick: s.t, Key: KeyOf(*i), At: to.ID})
		if to.Outcome != "" {
			i.Ending = to.Outcome
			s.in.ended[KeyOf(*i)] = true
			s.events = append(s.events, Event{T: "ended", Tick: s.t, Key: KeyOf(*i), Outcome: to.Outcome})
		}
	}
}
