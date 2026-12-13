package present

import (
	"slices"
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/tick"
)

const partsMax = 2

// statusOrder is the status line's order of items: the viewer's own first, then the newest change, then the key.
// An item is the viewer's when its last spawn, or whatever holds it where it is (whyHead's first step), goes back
// to an actor's ref, or to a claim whose event's refs do (a claim that never switched: one of its cause inputs).
func (f *facts) statusOrder() []tick.Item {
	var items []tick.Item
	for _, i := range f.m.Items {
		if i.Ending == "" || i.Since == f.m.Tick {
			items = append(items, i)
		}
	}
	slices.SortFunc(items, func(x, y tick.Item) int { return strings.Compare(tick.KeyOf(x), tick.KeyOf(y)) })
	if len(items) < 2 {
		return items
	}
	type mark struct {
		tick int
		ok   bool
	}
	marks := map[string][]mark{}
	memo := map[string]bool{}
	memoed := map[string]bool{}
	idOf := func(r tick.Ref) string { return r.Node + "|" + r.Key + "|" + itoa(r.Tick) }
	// quick answers a ref without a walk: an actor, a mark, or a ref already in the walk (a ring reads false).
	quick := func(r tick.Ref) (bool, bool) {
		if f.isActor(r.Node) {
			return true, true
		}
		ms := marks[r.Node+"|"+r.Key]
		for j := len(ms) - 1; j >= 0; j-- {
			if ms[j].tick <= r.Tick {
				return ms[j].ok, true
			}
		}
		if id := idOf(r); memoed[id] {
			return memo[id], true
		}
		return false, false
	}
	type frame struct {
		ref tick.Ref
		ins []*tick.LinkInfo
		i   int
	}
	enter := func(r tick.Ref) frame {
		id := idOf(r)
		memoed[id], memo[id] = true, false
		return frame{ref: r, ins: f.w.CauseIn(r.Node)}
	}
	// yours is present.ts's recursion on an explicit stack: the walk goes back one tick per cause input, so a
	// ring that never switched must not cost stack at tick 10000.
	yours := func(r tick.Ref) bool {
		if v, ok := quick(r); ok {
			return v
		}
		st := []frame{enter(r)}
		var ret, have bool
		for len(st) > 0 {
			fr := &st[len(st)-1]
			result, done := false, false
			if have {
				have = false
				if ret {
					result, done = true, true
				} else {
					fr.i++
				}
			}
			pushed := false
			for !done && fr.ref.Tick > 0 && fr.i < len(fr.ins) {
				l := fr.ins[fr.i]
				key := fr.ref.Key
				if f.scope[l.A] == tick.ScopeWorld {
					key = ""
				}
				c := tick.Ref{Node: l.A, Key: key, Tick: fr.ref.Tick - 1}
				if v, ok := quick(c); ok {
					if v {
						result, done = true, true
					} else {
						fr.i++
					}
					continue
				}
				st = append(st, enter(c))
				pushed = true
				break
			}
			if pushed {
				continue
			}
			memo[idOf(fr.ref)] = result
			st = st[:len(st)-1]
			ret, have = result, true
		}
		return ret
	}
	anyYours := func(rs []tick.Ref) bool {
		for _, r := range rs {
			if yours(r) {
				return true
			}
		}
		return false
	}
	// A ref names a tick before its event's, so the marks it reads are all set when it is read.
	for _, e := range f.log {
		if e.T == "claim" {
			k := e.Node + "|" + e.Key
			marks[k] = append(marks[k], mark{e.Tick, anyYours(e.Refs)})
		}
	}
	mine := map[string]bool{}
	for _, i := range items {
		spawn := -1
		for j := len(f.log) - 1; j >= 0; j-- {
			if e := &f.log[j]; e.T == "spawned" && subjectOf(e.Key) == i.Subject {
				spawn = j
				break
			}
		}
		ok := spawn >= 0 && yours(f.log[spawn].By)
		if !ok {
			if h, has := f.whyHead(i.Subject); has {
				ok = anyYours(h.By)
			}
		}
		mine[i.Subject] = ok
	}
	slices.SortFunc(items, func(x, y tick.Item) int {
		if mine[x.Subject] != mine[y.Subject] {
			if mine[x.Subject] {
				return -1
			}
			return 1
		}
		if x.Since != y.Since {
			return y.Since - x.Since
		}
		return strings.Compare(tick.KeyOf(x), tick.KeyOf(y))
	})
	return items
}

// jsEntries orders ids as Object.entries does: array-index keys first, in numeric order, then the rest in
// insertion order.
func jsEntries(ids []string) []string {
	var idx, rest []string
	for _, id := range ids {
		if n, err := strconv.ParseUint(id, 10, 32); err == nil && n < 1<<32-1 && strconv.FormatUint(n, 10) == id {
			idx = append(idx, id)
		} else {
			rest = append(rest, id)
		}
	}
	slices.SortFunc(idx, func(x, y string) int {
		a, _ := strconv.ParseUint(x, 10, 32)
		b, _ := strconv.ParseUint(y, 10, 32)
		return int(int64(a) - int64(b))
	})
	return append(idx, rest...)
}

func capped(parts []string) []string {
	if len(parts) > partsMax {
		return append(parts[:partsMax:partsMax], "+"+itoa(len(parts)-partsMax)+" more")
	}
	return parts
}

func endMark(win bool) string {
	if win {
		return "✓"
	}
	return "✕"
}

// statusText is the one status line. A press refused this tick fills it; otherwise every item in flight, joined by
// "; ", at most partsMax parts; with none, the last ending, each wait that counts, each item that rests, then the
// facts that differ from the baseline.
func (f *facts) statusText(label func(string) string) string {
	var thisTick []tick.Event
	for _, e := range f.log {
		if e.Tick == f.m.Tick {
			thisTick = append(thisTick, e)
		}
	}
	for _, e := range thisTick {
		if e.T == "refused" {
			return label(e.Wish.Target) + " refused: " + e.Reason
		}
	}
	revoked := map[string]tick.Event{}
	named := map[string]bool{}
	for _, e := range thisTick {
		if e.T == "revoked" {
			revoked[e.Subject] = e
			named[e.Subject] = true
		}
	}
	var parts []string
	for _, gate := range f.gates() {
		var here []string
		for _, i := range f.turnAt(gate) {
			if !named[i.Subject] {
				here = append(here, i.Subject)
			}
		}
		if len(here) == 0 {
			continue
		}
		var chips []string
		for _, h := range here {
			named[h] = true
			chips = append(chips, "#"+h)
		}
		todo := ""
		if n, ok := f.g.Node(gate); ok && n.Attrs[tick.AttrPrompt] != "" {
			todo = n.Attrs[tick.AttrPrompt]
		} else {
			var ls []string
			for _, l := range f.w.Links {
				if l.Authority == gate {
					ls = append(ls, label(l.B))
				}
			}
			todo = strings.Join(ls, " or ")
		}
		parts = append(parts, "waiting for you at "+label(gate)+" · "+todo+" ("+strings.Join(chips, ", ")+")")
	}

	var resting []tick.Item
	for _, i := range f.statusOrder() {
		if r, ok := revoked[i.Subject]; ok {
			var what []string
			for _, c := range r.Claims {
				if at := strings.Index(c, "("); at >= 0 {
					what = append(what, label(c[:at]))
				} else if len(c) > 0 {
					what = append(what, label(c[:len(c)-1])) // slice(0, -1), as present.ts
				} else {
					what = append(what, label(""))
				}
			}
			now := "#" + i.Subject + " is now @" + itoa(i.Version)
			if what = uniq(what); len(what) > 0 {
				now += " · revoked: " + strings.Join(what, ", ")
			}
			parts = append(parts, now)
			continue
		}
		if named[i.Subject] || (i.Ending != "" && i.Since != f.m.Tick) {
			continue
		}
		amber := f.amberOf(i)
		held := f.heldBy(i)
		switch {
		case i.Ending != "":
			parts = append(parts, "#"+i.Subject+" reached "+label(i.At)+" "+endMark(i.Ending == "win"))
		case i.WaitUntil != 0 && f.m.Tick < i.WaitUntil:
			delay := 0
			if n := f.w.Node(i.At); n != nil {
				delay = n.Delay
			}
			parts = append(parts, "#"+i.Subject+" in "+label(i.At)+" ("+itoa(f.m.Tick-i.Since+1)+" of "+itoa(delay)+")")
		case i.Arrive != 0:
			for _, l := range f.w.Links {
				if l.ID == i.At {
					parts = append(parts, "#"+i.Subject+" moving "+label(l.A)+" → "+label(l.B))
					break
				}
			}
		case len(amber) == 0:
			resting = append(resting, i) // R15: resting is not waiting
		case slices.ContainsFunc(amber, func(b tick.Blocker) bool { return b.T == "none" }):
			parts = append(parts, "#"+i.Subject+" is stuck at "+label(i.At)+": no way out")
		case len(held) > 0:
			next, ws, _ := f.heldWords(i, held, label)
			if next {
				parts = append(parts, "#"+i.Subject+" "+leaveWords(ws, label(i.At)))
			} else {
				parts = append(parts, "#"+i.Subject+" waits at "+label(i.At)+" until "+strings.Join(ws, " or "))
			}
		default:
			parts = append(parts, "#"+i.Subject+" at "+label(i.At))
		}
	}
	if len(parts) > 0 {
		return strings.Join(capped(parts), "; ")
	}

	var ended *tick.Item
	for _, i := range f.keyed() {
		if i.Ending != "" && (ended == nil || i.Since > ended.Since) {
			ended = &i
		}
	}
	if ended != nil && len(resting) == 0 {
		return "#" + ended.Subject + " reached " + label(ended.At) + " " + endMark(ended.Ending == "win")
	}
	var ids []string
	for _, n := range f.w.Nodes {
		if _, ok := f.counts[n.ID]; ok && n.Kind == tick.KindWait {
			ids = append(ids, n.ID)
		}
	}
	var counting []string
	for _, id := range jsEntries(ids) {
		c := f.counts[id]
		counting = append(counting, label(id)+" "+itoa(c[0])+" of "+itoa(c[1])+" ticks")
	}
	if len(counting) > 0 {
		return strings.Join(capped(counting), "; ")
	}
	var rests []string
	for _, i := range resting {
		if i.Since > 0 {
			_, ws, _ := f.heldWords(i, f.heldBy(i), label)
			s := "#" + i.Subject + " rests at " + label(i.At)
			if len(ws) > 0 {
				s += " until " + strings.Join(ws, " or ")
			}
			rests = append(rests, s)
		}
	}
	rests = capped(rests)
	var on, off, diff []string
	for _, n := range f.w.Nodes {
		if h := f.claimed(n.ID); h && !f.base[n.ID] {
			on = append(on, label(n.ID))
		} else if !h && f.base[n.ID] {
			off = append(off, label(n.ID))
		}
	}
	if len(on) > 0 {
		diff = append(diff, "on: "+strings.Join(on, ", "))
	}
	if len(off) > 0 {
		diff = append(diff, "off: "+strings.Join(off, ", "))
	}
	if len(rests) > 0 || len(diff) > 0 {
		var out []string
		if len(rests) > 0 {
			out = append(out, strings.Join(rests, "; "))
		}
		return strings.Join(append(out, diff...), " · ")
	}
	if len(f.base) > 0 {
		return "all as at start"
	}
	for _, n := range f.w.Nodes {
		if form, b := tick.Form(n.Kind); b == "press" {
			if form == "Thing" {
				return "no item yet · press " + label(n.ID)
			}
			return "nothing on · press " + label(n.ID)
		}
	}
	return "nothing on"
}

// keyed is the items sorted by key.
func (f *facts) keyed() []tick.Item {
	items := slices.Clone(f.m.Items)
	slices.SortFunc(items, func(x, y tick.Item) int { return strings.Compare(tick.KeyOf(x), tick.KeyOf(y)) })
	return items
}
