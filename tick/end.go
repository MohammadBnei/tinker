package tick

import (
	"maps"
	"slices"
	"strconv"
)

// end finishes the tick: Revoke (R12), then R8's memory, then Fell. The returned Marking is the end of t.
func (s *tickRun) end() (Marking, []Event) {
	kept, now := s.revoke()
	s.fallMemory(now)
	return Marking{Tick: s.t, Seq: s.m.Seq + len(s.events), TickSeconds: s.m.TickSeconds,
		Items: s.items, Claims: kept, Fell: s.fellList(now), Mem: s.mem}, s.events
}

// revoke (R12): one event per subject whose version rose, by subject. It lists the claims the old key still holds
// after Derive (node order, momentary kinds left out), and they all drop. A world claim is never touched.
func (s *tickRun) revoke() (kept []Claim, now map[string]bool) {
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
	kept = []Claim{}
	now = map[string]bool{}
	for _, c := range s.claims {
		if !gone[c.Key] {
			kept = append(kept, c)
			now[c.Node+"|"+c.Key] = true
		}
	}
	return kept, now
}

// fallMemory (R8): a world fact read by a wait through a not keeps the tick it fell, until it holds again.
func (s *tickRun) fallMemory(now map[string]bool) {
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
}

// fellList is the claims held at t-1 that the kept claims do not hold now.
func (s *tickRun) fellList(now map[string]bool) []string {
	fellNow := []string{}
	for _, c := range s.m.Claims {
		if k := c.Node + "|" + c.Key; !now[k] && !slices.Contains(fellNow, k) {
			fellNow = append(fellNow, k)
		}
	}
	return fellNow
}
