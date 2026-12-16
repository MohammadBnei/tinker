package tick

import (
	"math"
	"slices"
)

// way is one way out of a place as Route reads it: its link, its target's room left, and its closed terms.
type way struct {
	link   *LinkInfo
	room   int
	closed []string
}

// route: parked items in (since, key) order take their first open out-flow, in link order (R11). Terms read t-1;
// room is counted once, here, and each departure takes one room in its target at once (R9).
func (s *tickRun) route() {
	for _, n := range s.w.Nodes {
		if n.HasCap {
			s.arb.room[n.ID] = n.Capacity - s.w.occupancy(s.items, n.ID)
		}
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
		ways, open := s.waysOut(*item)
		if len(open) == 0 {
			continue
		}
		out := pick(s.w.Node(item.At).Route, open).link
		s.depart(item, out, pastOf(ways, out))
	}
}

// waysOut lists an item's out-flows with their closed terms and their target's room; open is the ways with no closed
// term and room left, in link order.
func (s *tickRun) waysOut(item Item) (ways []way, open []option) {
	key := KeyOf(item)
	for _, l := range s.w.WaysOut(item) {
		wy := way{link: l, room: math.MaxInt}
		if r, ok := s.arb.room[l.B]; ok {
			wy.room = r
		}
		for _, r := range Terms(l) {
			if _, held := Holding(s.m, r.Node, key); held == r.Not {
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
	return ways, open
}

// pastOf is the closed terms of the ways before the one taken, in link order.
func pastOf(ways []way, out *LinkInfo) []string {
	past := []string{}
	for _, wy := range ways {
		if wy.link == out {
			break
		}
		past = append(past, wy.closed...)
	}
	return past
}

// depart moves an item down the way it took: a bump raises its version, it takes one room in its target, and the
// departure is logged.
func (s *tickRun) depart(item *Item, out *LinkInfo, past []string) {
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
