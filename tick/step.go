package tick

import (
	"cmp"
	"maps"
	"math"
	"slices"
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// option is an out-flow a parked item may take now, and the room its target has left in this Route.
type option struct {
	link *LinkInfo
	room int
}

// pick takes the open way a place's rule names. open is never empty and is in link order. first-fit: the first.
// least-loaded: the most room left, strict > so ties go to link order (an uncapped target has MaxInt room).
func pick(route string, open []option) option {
	best := open[0]
	if route == "least-loaded" {
		for _, o := range open[1:] {
			if o.room > best.room {
				best = o
			}
		}
	}
	return best
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func byWish(x, y Wish) int {
	return cmp.Or(strings.Compare(x.Target, y.Target), strings.Compare(deref(x.Key), deref(y.Key)), strings.Compare(x.Actor, y.Actor))
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

// Allow is a host's check of one wish, run first, before any engine rule. "" allows it; any other text refuses it and
// Step logs {refused, reason} like an engine refusal. Pure: no clock, no state; it gets a copy of the wish and must not change it. Edits (Place, Link, Remove, Reset) get
// no hook; the host checks before it calls. A freeze is the host's rule too: it stops calling Step, or allows nothing.
type Allow func(w Wish) string

// Step is one tick: Ingest, Arrive, Derive, Route, Revoke (R2). Pure: g and m are never changed. Every read sees
// m (the end of t-1); everything written is of tick t = m.Tick+1. Like v5 it does not validate: (g, m) is valid by
// construction. Strings compare by byte; JS compares by UTF-16 code unit.
// ponytail: byte order; add a jsLess helper if a subject ever holds astral characters beside U+E000..U+FFFF.
func Step(g *graph.Graph, m Marking, wishes []Wish, allow Allow) (Marking, []Event) {
	s := begin(g, m, allow)

	// 1. Ingest: wishes in (target, key, actor) order, each checked against m. A wish that passes its gates becomes
	// a press, a switch or a rise.
	s.ingest(wishes)
	s.causeRises()

	// 2. Arrive: items due at t land, in key order; a delay place sets their timer, an outcome ends them.
	s.arrive()

	// 3. Derive: the claims of t for "" and every key live at the start of the step, from the claims of t-1.
	// A key that ended in Arrive drops its claims by ended and is derived no more.
	s.claim()

	// 4. Route: parked items in (since, key) order take their first open out-flow, in link order (R11). Terms
	// read t-1; room is counted once, here, and each departure takes one room in its target at once (R9).
	for _, n := range s.w.Nodes {
		if n.HasCap {
			s.arb.room[n.ID] = n.Capacity - s.w.occupancy(s.items, n.ID)
		}
	}
	type way struct {
		link   *LinkInfo
		room   int
		closed []string
	}
	for _, ix := range s.w.parked(s.items) {
		item := &s.items[ix]
		if item.WaitUntil > s.t {
			continue
		}
		// A queue releases its head only (FIFO): the first item in try order still parked there.
		if n := s.w.Node(item.At); n != nil && kinds[n.Kind].fifo && s.w.head(s.items, item.At) != ix {
			continue
		}
		key := KeyOf(*item)
		// Each way out with its closed terms and its target's room; the place's rule picks among the open ones.
		var ways []way
		var open []option
		for _, l := range s.w.WaysOut(*item) {
			wy := way{link: l, room: math.MaxInt}
			if r, ok := s.arb.room[l.B]; ok {
				wy.room = r
			}
			for _, r := range Terms(l) {
				if _, held := Holding(m, r.Node, key); held == r.Not {
					if r.Not {
						wy.closed = append(wy.closed, "!"+r.Node)
					} else {
						wy.closed = append(wy.closed, r.Node)
					}
				}
			}
			ways = append(ways, wy)
			if len(wy.closed) == 0 && wy.room > 0 {
				open = append(open, option{l, wy.room})
			}
		}
		if len(open) == 0 {
			continue
		}
		out := pick(s.w.Node(item.At).Route, open).link
		// past: the closed terms of the ways before the one taken, in link order.
		past := []string{}
		for _, wy := range ways {
			if wy.link == out {
				break
			}
			past = append(past, wy.closed...)
		}
		if out.Bump {
			s.raise(item)
		}
		if r, ok := s.arb.room[out.B]; ok {
			s.arb.room[out.B] = r - 1
		}
		item.At, item.Since, item.Arrive, item.WaitUntil = out.ID, s.t, s.t+1, 0
		s.events = append(s.events, Event{T: "departed", Tick: s.t, Key: KeyOf(*item), Link: out.ID, Arrive: s.t + 1,
			Via: nonNil(slices.Clone(out.When)), Past: past})
	}

	// 5. Revoke (R12): one event per subject whose version rose, by subject. It lists the claims the old key still
	// holds after Derive (node order, buttons left out), and they all drop. A world claim is never touched.
	subjects := slices.Sorted(maps.Keys(s.arb.raised))
	gone := map[string]bool{}
	for _, subject := range subjects {
		old := subject + "@" + strconv.Itoa(s.arb.raised[subject])
		gone[old] = true
		held := []string{}
		for _, c := range s.claims {
			if n := s.w.Node(c.Node); c.Key == old && !kinds[n.Kind].momentary {
				held = append(held, c.Node+"("+old+")")
			}
		}
		s.events = append(s.events, Event{T: "revoked", Tick: s.t, Subject: subject, Version: s.arb.raised[subject], Claims: held})
	}
	kept := []Claim{}
	now := map[string]bool{}
	for _, c := range s.claims {
		if !gone[c.Key] {
			kept = append(kept, c)
			now[c.Node+"|"+c.Key] = true
		}
	}
	// R8: a world fact read by a wait through a not keeps the tick it fell, until it holds again.
	for _, l := range s.w.Links {
		if l.Kind != EdgeCause || !l.Not || s.w.Node(l.B).Kind != KindWait {
			continue
		}
		if now[l.A+"|"] {
			delete(s.mem, "off/"+l.A)
		} else if _, ok := s.before[l.A+"|"]; ok {
			s.mem["off/"+l.A] = s.t
		}
	}
	fellNow := []string{}
	for _, c := range m.Claims {
		if k := c.Node + "|" + c.Key; !now[k] && !slices.Contains(fellNow, k) {
			fellNow = append(fellNow, k)
		}
	}
	return Marking{Tick: s.t, Seq: m.Seq + len(s.events), TickSeconds: m.TickSeconds,
		Items: s.items, Claims: kept, Fell: fellNow, Mem: s.mem}, s.events
}
