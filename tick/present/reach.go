package present

import "git.bnei.dev/MohammadBnei/tinker/tick"

// reach is which claims could ever switch for key (R17): on holds the told nodes some future can make hold, off
// those it can make not hold. at is where the item is: a gated button can be pressed at a place it can still
// reach along flows. The least fixpoint over the cause graph; each pass only adds facts.
func (f *facts) reach(key, at string) (on, off map[string]bool) {
	var told []*tick.NodeInfo
	on, off = map[string]bool{}, map[string]bool{}
	for i := range f.w.Nodes {
		n := &f.w.Nodes[i]
		if !tick.Told(n.Kind) {
			continue
		}
		told = append(told, n)
		if _, h := tick.Holding(f.m, n.ID, f.claimKey(n.ID, key)); h {
			on[n.ID] = true
		} else {
			off[n.ID] = true
		}
	}
	ahead := map[string]bool{at: true}
	for grew := true; grew; {
		grew = false
		for _, l := range f.w.Links {
			if l.Kind == tick.EdgeFlow && ahead[l.A] && !ahead[l.B] {
				ahead[l.B] = true
				grew = true
			}
		}
	}
	// can: a cause input can read lit (or unlit); a place always can (items come and go).
	can := func(l *tick.LinkInfo, lit bool) bool {
		a := f.w.Node(l.A)
		if !tick.Told(a.Kind) {
			return true
		}
		if lit != l.Not {
			return on[a.ID]
		}
		return off[a.ID]
	}
	for grew := true; grew; {
		size := len(on) + len(off)
		for _, n := range told {
			ins := f.w.CauseIn(n.ID)
			lits, unlits := 0, 0
			for _, l := range ins {
				if can(l, true) {
					lits++
				}
				if can(l, false) {
					unlits++
				}
			}
			var canOn, canOff bool
			switch n.Kind {
			case tick.KindState:
				canOn = f.scope[n.ID] == tick.ScopeWorld || lits > 0
				canOff = f.scope[n.ID] == tick.ScopeWorld
			case tick.KindButton:
				for _, l := range f.w.Links {
					if l.Kind == tick.EdgeWish && l.B == n.ID && (l.Authority == "" || ahead[l.Authority]) {
						canOn = true
					}
				}
				canOff = true
			case tick.KindClock:
				canOn, canOff = true, true
			case tick.KindAny, tick.KindAll:
				need := f.w.NeedOf(n)
				canOn = len(ins) > 0 && lits >= need
				canOff = unlits >= len(ins)-need+1
			case tick.KindWait:
				canOn = len(ins) > 0 && lits == len(ins)
				canOff = unlits > 0
			case tick.KindCount:
				canOn = lits > 0
			}
			if canOn {
				on[n.ID] = true
			}
			if canOff {
				off[n.ID] = true
			}
		}
		grew = len(on)+len(off) > size
	}
	return on, off
}

// canLeave: a parked item could ever leave (R17; the card's "can never leave" is its negation): its timer runs,
// or one of its ways out could open and its target has room ever. Behind a Store head, the head could leave too.
// ponytail: each term is judged on its own, so a way that needs both x and !x reads as could-open.
func (f *facts) canLeave(item tick.Item) bool {
	if item.WaitUntil > f.m.Tick {
		return true
	}
	on, off := f.reach(tick.KeyOf(item), item.At)
	opens := func(terms []tick.Term, drain bool) bool {
		for _, t := range terms {
			ok := drain && f.scope[t.Node] != tick.ScopeWorld
			if !ok && t.Not {
				ok = off[t.Node]
			} else if !ok {
				ok = on[t.Node]
			}
			if !ok {
				return false
			}
		}
		return true
	}
	// roomEver: room now, or a drain whose guard could open (its world terms by reach; an item-scope term on
	// another item's way is read as able to open). ponytail: a drain's item terms are not walked per key.
	roomEver := func(id string) bool {
		n := f.w.Node(id)
		if !n.HasCap || f.w.Occupancy(f.m, id) < n.Capacity {
			return true
		}
		for _, l := range f.w.Links {
			if l.Kind == tick.EdgeFlow && l.A == id && opens(tick.Terms(&l), true) {
				return true
			}
		}
		return false
	}
	open := false
	for _, l := range f.w.WaysOut(item) {
		open = open || (roomEver(l.B) && opens(tick.Terms(l), false))
	}
	if n := f.w.Node(item.At); !open || n == nil || n.Kind != tick.KindQueue {
		return open
	}
	head, _ := f.w.HeadOf(f.m, item.At)
	return head.Subject == item.Subject || f.canLeave(head)
}
