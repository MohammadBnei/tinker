package present

import (
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

func itoa(n int) string { return strconv.Itoa(n) }

// Departed is an item's last departure: the flow, the tick, and the guard terms it read ("x", "!y").
type Departed struct {
	Link      string
	Tick      int
	Via, Past []string
}

// Missing is an input that kept a node off: a ref that reads false, or (Short) a wait's input held Held of
// Delay ticks, too briefly.
type Missing struct {
	Ref         tick.Ref
	Not, Short  bool
	Held, Delay int
}

// WhyStep is one step of a why-chain (present.ts WhyStep). The head step (an item) has Head set; every later
// step is a told node's claim: On says it went on (or off), and Never marks a node that never switched, whose
// Missing names the inputs that kept it off. Line is the step as text, ids not labels.
type WhyStep struct {
	Node, Key string
	Tick      int
	By        []tick.Ref
	Line      string
	On        bool
	Head      bool // the item's own step
	Parked    bool // Head only: the item is parked, so Blockers is its blockers (possibly none)
	Blockers  []tick.Blocker
	Departed  *Departed
	Never     bool
	Missing   []Missing
}

// Entry names what a why is asked of: a Subject (an item), or a told Node with an optional Key (world nodes
// drop it) and Tick. Tick -1 is now, so a zero Entry is not "now": set it.
type Entry struct {
	Subject, Node, Key string
	Tick               int
}

func subjectOf(k string) string { s, _, _ := strings.Cut(k, "@"); return s }

func (f *facts) item(subject string) (tick.Item, bool) {
	for _, i := range f.m.Items {
		if i.Subject == subject {
			return i, true
		}
	}
	return tick.Item{}, false
}

func (f *facts) parked(it tick.Item) bool {
	for _, p := range f.w.ParkedOrder(f.m) {
		if p.Subject == it.Subject {
			return true
		}
	}
	return false
}

// WhyChain is why subject's item is where it is (R14), read from the marking and the log of every step since
// the first world: a head step for the item, then ClaimChain from its terms. Empty for a subject with no item.
func WhyChain(g *graph.Graph, m tick.Marking, log []tick.Event, subject string) []WhyStep {
	return newFacts(g, m, log).whyChain(subject)
}

func (f *facts) whyChain(subject string) []WhyStep {
	head, ok := f.whyHead(subject)
	if !ok {
		return nil
	}
	return append([]WhyStep{head}, f.claimChain(head.By)...)
}

// termRef: a term "x" or "!x" read for key k at tick.
func (f *facts) termRef(term, k string, tk int) tick.Ref {
	node := strings.TrimPrefix(term, "!")
	return tick.Ref{Node: node, Key: f.claimKey(node, k), Tick: tk}
}

func (f *facts) whyHead(subject string) (WhyStep, bool) {
	item, ok := f.item(subject)
	if !ok {
		return WhyStep{}, false
	}
	key := tick.KeyOf(item)
	if f.parked(item) {
		bs := f.w.Blockers(f.m, item)
		var words []string
		var walk []tick.Ref
		for _, b := range bs {
			words = append(words, blockerText(b, func(id string) string { return id }))
			if b.T == "term" {
				walk = append(walk, f.termRef(b.Node, key, f.m.Tick-1))
			}
		}
		line := "#" + subject + " waits at " + item.At + " since " + itoa(item.Since)
		if len(words) > 0 {
			line += " for " + strings.Join(words, ", ")
		}
		return WhyStep{Head: true, Parked: true, Node: item.At, Key: key, Tick: item.Since, By: walk, Line: line, Blockers: bs}, true
	}
	st := WhyStep{Head: true, Node: item.At, Key: key, Tick: item.Since,
		Line: "#" + subject + " at " + item.At + " since " + itoa(item.Since)}
	// the last departure of this subject (any version): the 'key' of a departed event
	for i := len(f.log) - 1; i >= 0; i-- {
		d := f.log[i]
		if d.T != "departed" || subjectOf(d.Key) != subject {
			continue
		}
		var link *tick.LinkInfo
		for j := range f.w.Links {
			if f.w.Links[j].ID == d.Link {
				link = &f.w.Links[j]
			}
		}
		if link == nil {
			break
		}
		// A bump raised the version as it departed; its terms were read with the key it had before.
		read := d.Key
		if link.Bump {
			_, v, _ := tick.ParseKey(d.Key)
			read = subject + "@" + itoa(v-1)
		}
		terms := func(ts []string) string {
			var out []string
			for _, x := range ts {
				if strings.HasPrefix(x, "!") {
					x = "not " + x[1:]
				}
				out = append(out, x)
			}
			return strings.Join(out, ", ")
		}
		st.Line += ", from " + link.A + " at " + itoa(d.Tick)
		if len(d.Via) > 0 {
			st.Line += " via " + terms(d.Via)
		}
		if len(d.Past) > 0 {
			st.Line += " past " + terms(d.Past)
		}
		for _, x := range append(append([]string{}, d.Via...), d.Past...) {
			st.By = append(st.By, f.termRef(x, read, d.Tick-1))
		}
		st.Departed = &Departed{Link: link.ID, Tick: d.Tick, Via: d.Via, Past: d.Past}
		break
	}
	return st, true
}

// keyed says an event carries a key: spawned, arrived, ended, departed, and (withClaim) claim. present.ts has
// two checks of 'key' in e and they differ: sinceAt's last move leaves claims out (:1022), its "never moved"
// test counts them (:1025). Refused and revoked have no key, whatever Event.Key holds.
func keyed(e *tick.Event, withClaim bool) bool {
	switch e.T {
	case "spawned", "arrived", "ended", "departed":
		return true
	case "claim":
		return withClaim
	}
	return false
}

// sinceAt is the tick node(k) went on, if it holds at the end of tick m.
func (f *facts) sinceAt(node, k string, m int) (int, bool) {
	if n := f.w.Node(node); n != nil && tick.Told(n.Kind) {
		on, at, _ := f.claimAt(node, f.claimKey(node, k), m)
		return at, on
	}
	// A place holds k while k's item is parked there: its last move at or before m says where it is.
	for i := len(f.log) - 1; i >= 0; i-- {
		if e := &f.log[i]; keyed(e, false) && e.Key == k && e.Tick <= m {
			if (e.T == "spawned" || e.T == "arrived") && e.At == node {
				return e.Tick, true
			}
			return 0, false
		}
	}
	for _, it := range f.m.Items {
		if tick.KeyOf(it) != k {
			continue
		}
		for i := range f.log {
			if keyed(&f.log[i], true) && f.log[i].Key == k {
				return 0, false
			}
		}
		return it.Since, it.At == node
	}
	return 0, false
}

// ClaimChain is the claim walk (R14), the one owner of "why does this claim hold or not": from each entry, a
// depth-first walk over the claims, each node(key) once, as its last claim event at or before the tick that
// mattered, then each of its refs. A node that never switched prints "N never on: I1, I2 off". The walk stops at
// an actor, a place and an ended item (they are not told).
// ponytail: an item placed in the first world and never moved since is read from the marking; a log that starts
// later than the first world reads its missing past as the baseline.
func ClaimChain(g *graph.Graph, m tick.Marking, log []tick.Event, entries ...Entry) []WhyStep {
	f := newFacts(g, m, log)
	rs := make([]tick.Ref, len(entries))
	for i, e := range entries {
		rs[i] = tick.Ref{Node: e.Node, Key: e.Key, Tick: e.Tick}
		if e.Tick < 0 {
			rs[i].Tick = m.Tick
		}
	}
	return f.claimChain(rs)
}

// claimChain walks with an explicit stack: pre-order, a node(key) marked when popped, children pushed in
// reverse, which is the recursive walk's order, and no recursion for a long chain on a small wasm stack.
func (f *facts) claimChain(entries []tick.Ref) []WhyStep {
	var steps []WhyStep
	seen := map[string]bool{}
	var stack []tick.Ref
	push := func(rs []tick.Ref) {
		for i := len(rs) - 1; i >= 0; i-- {
			stack = append(stack, rs[i])
		}
	}
	for i := len(entries) - 1; i >= 0; i-- {
		e := entries[i]
		e.Key = f.claimKey(e.Node, e.Key)
		stack = append(stack, e)
	}
	for len(stack) > 0 {
		r := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		n := f.w.Node(r.Node)
		if n == nil || !tick.Told(n.Kind) || seen[r.Node+"|"+r.Key] {
			continue
		}
		seen[r.Node+"|"+r.Key] = true
		st := f.claimStep(r, n)
		steps = append(steps, st)
		push(st.By)
	}
	return steps
}

func (f *facts) claimStep(r tick.Ref, n *tick.NodeInfo) WhyStep {
	name := r.Node
	if r.Key != "" {
		name += "(" + r.Key + ")"
	}
	if e := f.lastClaim(r.Node, r.Key, r.Tick); e != nil {
		by := ""
		for i, b := range e.Refs {
			if i == 0 {
				by = " by "
			} else {
				by += ", "
			}
			by += tick.RefText(b, e.Tick, e.Key)
		}
		on := " off at "
		if e.On {
			on = " on at "
		}
		return WhyStep{Node: r.Node, Key: r.Key, Tick: e.Tick, By: e.Refs, Line: name + on + itoa(e.Tick) + by, On: e.On}
	}
	if _, ok := f.sinceAt(r.Node, r.Key, r.Tick); ok {
		return WhyStep{Node: r.Node, Key: r.Key, Line: name + " on at 0", On: true}
	}
	// Never switched: name the inputs that read false at the tick before (a wait's: not held long enough, read by
	// LitFor over the input as the log has it at a tick: its claim since it went on, or a NOT input's fall).
	m := r.Tick - 1
	type asAt struct {
		m                 tick.Marking
		since, fell       int
		hasSince, hasFell bool
	}
	at := func(l *tick.LinkInfo, tk int) asAt {
		k := f.claimKey(l.A, r.Key)
		a := asAt{m: tick.Marking{Tick: tk}}
		a.since, a.hasSince = f.sinceAt(l.A, r.Key, tk)
		if a.hasSince {
			a.m.Claims = []tick.Claim{{Node: l.A, Key: k, Since: a.since}}
		} else if l.Not {
			if e := f.lastClaim(l.A, k, tk); e != nil {
				a.fell, a.hasFell = e.Tick, true
				a.m.Mem = map[string]int{"off/" + l.A: e.Tick}
			}
		}
		return a
	}
	// A wait input's held ticks: whether it was too brief is read at m (what the wait read). The count shown is the
	// one at m, or, for a walk of the world as it is now (r.Tick >= tick-1), the count to now while neither the
	// input nor the wait has switched since: the count the label shows.
	heldOf := func(l *tick.LinkInfo) (brief, shown int) {
		then, now := at(l, m), at(l, f.m.Tick)
		live := r.Tick >= f.m.Tick-1 && f.lastClaim(r.Node, r.Key, f.m.Tick) == nil &&
			then.since == now.since && then.hasSince == now.hasSince && then.fell == now.fell && then.hasFell == now.hasFell
		brief = f.w.LitFor(then.m, l, r.Key)
		if live {
			return brief, f.w.LitFor(now.m, l, r.Key)
		}
		return brief, brief
	}
	ins := f.causeIn(r.Node)
	delay := 1
	if n.HasDelay {
		delay = n.Delay
	}
	const inf = int(^uint(0) >> 1) // JS Infinity: a wait with no inputs, or a fact of the first world
	brief, shown := make([]int, len(ins)), make([]int, len(ins))
	shortest, anyUnlit := inf, false
	unlit := func(l *tick.LinkInfo) bool { _, on := f.sinceAt(l.A, r.Key, m); return on == l.Not }
	for i, l := range ins {
		brief[i] = inf
		if n.Kind == tick.KindWait {
			brief[i], shown[i] = heldOf(l)
		}
		shortest = min(shortest, brief[i])
		anyUnlit = anyUnlit || unlit(l)
	}
	var off, on, short []string
	var by []tick.Ref
	missing := []Missing{}
	for i, l := range ins {
		ref := tick.Ref{Node: l.A, Key: f.claimKey(l.A, r.Key), Tick: m}
		text := tick.RefText(ref, m+1, r.Key)
		if unlit(l) {
			if l.Not {
				on = append(on, text)
			} else {
				off = append(off, text)
			}
			missing = append(missing, Missing{Ref: ref, Not: l.Not})
		} else if !anyUnlit && brief[i] < delay && brief[i] == shortest {
			h := min(shown[i], delay)
			p := ""
			if l.Not {
				p = "not "
			}
			short = append(short, p+text+" held "+itoa(h)+" of "+itoa(delay))
			missing = append(missing, Missing{Ref: ref, Not: l.Not, Short: true, Held: h, Delay: delay})
		} else {
			continue
		}
		by = append(by, ref)
	}
	var why []string
	if len(off) > 0 {
		why = append(why, strings.Join(off, ", ")+" off")
	}
	if len(on) > 0 {
		why = append(why, strings.Join(on, ", ")+" on")
	}
	why = append(why, short...)
	line := name + " never on"
	if len(why) > 0 {
		line += ": " + strings.Join(why, ", ")
	}
	return WhyStep{Node: r.Node, Key: r.Key, Tick: r.Tick, By: by, Line: line, Never: true, Missing: missing}
}
