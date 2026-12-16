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
	// Claim events come out by node order, then key: the loops below already walk them in that order.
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
			was, hadWas := s.before[n.ID+"|"+key]
			if s.in.ended[key] {
				if hadWas {
					s.events = append(s.events, Event{T: "claim", Tick: s.t, Node: n.ID, Key: key, Refs: []Ref{{Key: key, Tick: s.t}}})
				}
				continue
			}
			on := false
			var by []Ref
			switch n.Kind {
			case KindButton:
				who, ok := s.in.presses[n.ID+"|"+key]
				on = ok
				if ok {
					by = []Ref{s.actor(who)}
				}
			case KindClock:
				on = n.Period != 0 && s.t%n.Period == n.Phase
			case KindState: // R4a: set by the owner's switch, or by a set input held at t-1; then it latches
				if sw, ok := s.in.switches[n.ID]; ok {
					on, by = sw.on, []Ref{s.actor(sw.actor)}
				} else if hadWas {
					on = true
				} else {
					for _, l := range ins {
						if _, ok := Holding(m, l.A, key); ok {
							by = append(by, s.ref(l.A, key, s.t-1))
						}
					}
					on = len(by) > 0
				}
			case KindAny, KindAll:
				var moved, litIns []*LinkInfo
				for _, l := range ins {
					if Lit(m, l, key) {
						litIns = append(litIns, l)
					}
					if s.changed(l.A, key) {
						moved = append(moved, l)
					}
				}
				on = len(ins) > 0 && len(litIns) >= s.w.NeedOf(n)
				src := moved
				if len(moved) == 0 {
					for _, l := range ins {
						if Lit(m, l, key) == on {
							src = append(src, l)
						}
					}
				}
				for _, l := range src {
					by = append(by, s.ref(l.A, key, s.t-1))
				}
			case KindWait:
				// R8: every input read lit at t-1 for delay ticks (LitFor). On: by the input lit last, at the tick
				// it began; off: by the inputs that do not read lit.
				lits := make([]int, len(ins))
				on = len(ins) > 0
				for i, l := range ins {
					lits[i] = s.w.LitFor(m, l, key)
					on = on && lits[i] >= n.Delay
				}
				if on {
					i := slices.Index(lits, slices.Min(lits))
					tick := 0
					if lits[i] != litInf {
						tick = m.Tick - lits[i] + 1
					}
					by = []Ref{s.ref(ins[i].A, key, tick)}
				} else {
					for i, l := range ins {
						if lits[i] == 0 {
							by = append(by, s.ref(l.A, key, s.t-1))
						}
					}
				}
			case KindCount: // the nth rise of its inputs, per subject; a pushed key keeps its subject's count
				var up *LinkInfo
				for _, l := range ins {
					if Rose(m, l.A, s.claimKey(l.A, key)) {
						up = l
						break
					}
				}
				subject, _, _ := strings.Cut(key, "@")
				mk := n.ID + "|" + subject
				if up != nil {
					s.mem[mk]++
					by = []Ref{s.ref(up.A, key, s.t-1)}
				}
				on = s.mem[mk] >= n.N
			}
			if on {
				since := s.t
				if hadWas {
					since = was.Since
				}
				s.claims = append(s.claims, Claim{Node: n.ID, Key: key, Since: since})
			}
			if on != hadWas {
				// A button's own off and a clock carry no by.
				if n.Kind == KindClock || (n.Kind == KindButton && !on) {
					by = nil
				}
				s.events = append(s.events, Event{T: "claim", Tick: s.t, Node: n.ID, Key: key, On: on, Refs: nonNil(by)})
			}
		}
	}

	// 4. Route: parked items in (since, key) order take their first open out-flow, in link order (R11). Terms
	// read t-1; room is counted once, here, and each departure takes one room in its target at once (R9).
	room := map[string]int{}
	for _, n := range s.w.Nodes {
		if n.HasCap {
			room[n.ID] = n.Capacity - s.w.occupancy(s.items, n.ID)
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
		if n := s.w.Node(item.At); n != nil && n.Kind == KindQueue && s.w.head(s.items, item.At) != ix {
			continue
		}
		key := KeyOf(*item)
		// Each way out with its closed terms and its target's room; the place's rule picks among the open ones.
		var ways []way
		var open []option
		for _, l := range s.w.WaysOut(*item) {
			wy := way{link: l, room: math.MaxInt}
			if r, ok := room[l.B]; ok {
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
		if r, ok := room[out.B]; ok {
			room[out.B] = r - 1
		}
		item.At, item.Since, item.Arrive, item.WaitUntil = out.ID, s.t, s.t+1, 0
		s.events = append(s.events, Event{T: "departed", Tick: s.t, Key: KeyOf(*item), Link: out.ID, Arrive: s.t + 1,
			Via: nonNil(slices.Clone(out.When)), Past: past})
	}

	// 5. Revoke (R12): one event per subject whose version rose, by subject. It lists the claims the old key still
	// holds after Derive (node order, buttons left out), and they all drop. A world claim is never touched.
	subjects := slices.Sorted(maps.Keys(s.raised))
	gone := map[string]bool{}
	for _, subject := range subjects {
		old := subject + "@" + strconv.Itoa(s.raised[subject])
		gone[old] = true
		held := []string{}
		for _, c := range s.claims {
			if n := s.w.Node(c.Node); c.Key == old && n.Kind != KindButton {
				held = append(held, c.Node+"("+old+")")
			}
		}
		s.events = append(s.events, Event{T: "revoked", Tick: s.t, Subject: subject, Version: s.raised[subject], Claims: held})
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
