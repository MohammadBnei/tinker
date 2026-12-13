package present

import (
	"math"
	"slices"
	"strings"
	"unicode/utf16"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

// The names the view and a theme share. Go owns them (A3); a projector's Theme must cover each (theme.Check).
var (
	NodeStates = []string{"idle", "held", "waiting", "yourTurn", "win", "fail"}
	Statuses   = []string{"ok", "pending", "failed", "expired"}
	Marks      = []string{"unknown", "stale", "switch"}
	KeySlots   = []string{"slot1", "slot2", "slot3", "slot4"}
)

// The bits of Opts.Flags and NodeView.Flags, in Marks order. A host sets them per node id, never from the log.
// ponytail: where a host keeps them is decided in slice 5; here they only pass through Opts.
const (
	FlagUnknown uint8 = 1 << iota
	FlagStale
	FlagSwitch
)

// Opts are the page's inputs, none from the log: a subject chosen on the page (buttons act on it), a Theme's
// words (an id, a state name or "gloss/<id>" -> the text shown), and the host's flags per node id.
type Opts struct {
	Focus string
	Words map[string]string
	Flags map[string]uint8
}

// View is the tick's view model (present.ts ViewModel) minus the projector's fields: mode, item u and focused.
// Fill is [k, n] per wait or timer, which the projector divides.
type View struct {
	Tick    int
	Nodes   []NodeView
	Items   []ItemView
	Buttons []ButtonView
	Status  string
	Fill    map[string][2]int
	Order   map[string]int
	Change  bool
}

// NodeView is one node. Count and Need are "" when absent. A gate always writes Need, Needs and Inputs, even a
// gate with no inputs (needs 0).
type NodeView struct {
	ID, Label, State string
	Count, Need      string
	Needs            int
	Gate             bool
	Inputs           []Input
	Pulse            Pulse // Every 0: not a clock
	Switch, On       bool
	Flags            uint8
	Caption, Detail  string
	Gloss            string
	HasGloss         bool
}

// Input is a gate's cause input.
type Input struct {
	ID, Link, Label string
	On, Not         bool
}

// Pulse is a clock's period and next pulse tick.
type Pulse struct{ Every, Next int }

// ItemView is one token. Chip is #subject, never the version (the card and the buttons use Chip(key)). Exactly
// one of Link (in transit) and Node (parked or ended) is set.
type ItemView struct {
	Key, Chip  string
	Slot       int
	Link, Node string
	Ending     string
	Stack      int // 0: absent
	Parked     bool
	Since      int
}

// ButtonView is a wish link's button.
type ButtonView struct {
	ID, Label   string
	Wish        tick.Wish
	Armed, Turn bool
	Why         string
}

// SlotOf is an item's identity slot, 0..3: a fixed hash of its subject (h = h*31 + UTF-16 unit, uint32).
func SlotOf(key string) int {
	subject := key
	if at := strings.LastIndex(key, "@"); at >= 0 {
		subject = key[:at]
	}
	var h uint32
	for _, u := range utf16.Encode([]rune(subject)) {
		h = h*31 + uint32(u)
	}
	return int(h % uint32(len(KeySlots)))
}

// Present is the view model of the marking after the events in log (this run's since its first world).
// Pure: the same input gives the same output, whatever the order of m.Items (bar a gateKey tie).
func Present(g *graph.Graph, m tick.Marking, log []tick.Event, o Opts) View {
	f := newFacts(g, m, log)
	f.live = f.liveKeys()
	f.counts = f.countsOf()
	label := f.labeler(o.Words)
	states := f.nodeStates()
	draws := f.drawItems()

	v := View{Tick: m.Tick, Fill: map[string][2]int{}, Order: map[string]int{}}
	for _, id := range f.readingOrder() {
		v.Nodes = append(v.Nodes, f.nodeView(f.w.Node(id), states[id], label, o, draws))
	}
	v.Items = draws
	slices.SortFunc(v.Items, func(x, y ItemView) int { return strings.Compare(x.Key, y.Key) })

	for _, l := range f.w.Links {
		if l.Kind != tick.EdgeWish {
			continue
		}
		b := ButtonView{ID: l.ID, Wish: tick.Wish{Target: l.B, Actor: l.A}}
		var item *tick.Item
		var yours []tick.Item
		if l.Authority != "" {
			here := f.parkedAt(l.Authority)
			yours = f.turnAt(l.Authority)
			switch {
			case slices.IndexFunc(here, func(i tick.Item) bool { return i.Subject == o.Focus }) >= 0:
				item = &here[slices.IndexFunc(here, func(i tick.Item) bool { return i.Subject == o.Focus })]
			case len(yours) > 0:
				item = &yours[0]
			case len(here) > 0:
				item = &here[0]
			}
		}
		b.Label = "press " + label(l.B)
		b.Armed = l.Authority == "" || item != nil
		if item != nil {
			k := tick.KeyOf(*item)
			b.Wish.Key = &k
			b.Label += " " + Chip(k)
			b.Turn = slices.ContainsFunc(yours, func(i tick.Item) bool { return tick.KeyOf(i) == k })
		}
		if !b.Armed {
			b.Why = "nothing is at " + label(l.Authority)
		}
		v.Buttons = append(v.Buttons, b)
	}

	for i := range f.w.Nodes {
		n := &f.w.Nodes[i]
		var outs []*tick.LinkInfo
		guarded := 0
		for j := range f.w.Links {
			if l := &f.w.Links[j]; l.Kind == tick.EdgeFlow && l.A == n.ID {
				outs = append(outs, l)
				if l.When != nil {
					guarded++
				}
			}
		}
		if guarded >= 2 {
			for j, l := range outs {
				v.Order[l.ID] = j + 1
			}
		}
		if c, ok := f.counts[n.ID]; ok {
			if form, _ := tick.Form(n.Kind); n.Kind == tick.KindWait || (form == "Thing" && n.HasDelay) {
				v.Fill[n.ID] = c
			}
		}
	}
	v.Status = f.statusText(label)
	for _, e := range log {
		if e.Tick == m.Tick && e.T != "refused" {
			v.Change = m.Tick > 0
		}
	}
	return v
}

// liveKeys are the keys of the items not ended, in item order: the keys a gate's count and inputs may read.
func (f *facts) liveKeys() []string {
	var out []string
	for _, i := range f.m.Items {
		if i.Ending == "" {
			out = append(out, tick.KeyOf(i))
		}
	}
	return out
}

func (f *facts) parkedAt(at string) []tick.Item {
	var out []tick.Item
	for _, i := range f.w.ParkedOrder(f.m) {
		if i.At == at {
			out = append(out, i)
		}
	}
	return out
}

// gates are the nodes a wish link names as its authority, in link order, each once.
func (f *facts) gates() []string {
	var out []string
	for _, l := range f.w.Links {
		if l.Authority != "" && !slices.Contains(out, l.Authority) {
			out = append(out, l.Authority)
		}
	}
	return out
}

// turnAt is the items it is your turn for at gate: those parked there that no press through a wish link gated on
// gate was granted for since they arrived.
func (f *facts) turnAt(gate string) []tick.Item {
	gated := map[string]bool{}
	for _, l := range f.w.Links {
		if l.Kind == tick.EdgeWish && l.Authority == gate {
			gated[l.B] = true
		}
	}
	var out []tick.Item
	for _, i := range f.parkedAt(gate) {
		k := tick.KeyOf(i)
		if !slices.ContainsFunc(f.log, func(e tick.Event) bool {
			return e.T == "claim" && e.On && gated[e.Node] && e.Key == k && e.Tick >= i.Since
		}) {
			out = append(out, i)
		}
	}
	return out
}

// heldBy is what holds a parked item, other than its timer and having no way out.
func (f *facts) heldBy(i tick.Item) []tick.Blocker {
	var out []tick.Blocker
	for _, b := range f.w.Blockers(f.m, i) {
		if b.T != "until" && b.T != "none" {
			out = append(out, b)
		}
	}
	return out
}

// drawItems are the items as drawn at the start of the tick (frac 0).
func (f *facts) drawItems() []ItemView {
	var ended []tick.Item
	for _, i := range f.m.Items {
		if i.Ending != "" {
			ended = append(ended, i)
		}
	}
	slices.SortFunc(ended, func(x, y tick.Item) int {
		if x.Since != y.Since {
			return x.Since - y.Since
		}
		return strings.Compare(tick.KeyOf(x), tick.KeyOf(y))
	})
	placed := append(f.w.ParkedOrder(f.m), ended...)
	out := make([]ItemView, 0, len(f.m.Items))
	for _, i := range f.m.Items {
		d := ItemView{Key: tick.KeyOf(i), Chip: "#" + i.Subject, Slot: SlotOf(i.Subject), Ending: i.Ending, Since: i.Since}
		if i.Arrive != 0 {
			d.Link = i.At
		} else {
			d.Node, d.Parked = i.At, true
			n := 0
			for _, p := range placed {
				if p.At != i.At {
					continue
				}
				if p.Subject == i.Subject {
					d.Stack = n
					break
				}
				n++
			}
		}
		out = append(out, d)
	}
	return out
}

// countsOf is the count on each node, [k, n]: a place with room, its items over its capacity; a wait that does
// not hold yet, the ticks its inputs have all held for the furthest key; a Thing with a delay, the tick its
// oldest timed item is on; a count's most rises of any subject; a gate, its inputs that read true over its inputs.
func (f *facts) countsOf() map[string][2]int {
	out := map[string][2]int{}
	for i := range f.w.Nodes {
		n := &f.w.Nodes[i]
		form, _ := tick.Form(n.Kind)
		switch {
		case n.HasCap:
			out[n.ID] = [2]int{f.w.Occupancy(f.m, n.ID), n.Capacity}
		case n.Kind == tick.KindWait:
			ins := f.w.CauseIn(n.ID)
			keys := f.live
			if f.scope[n.ID] == tick.ScopeWorld {
				keys = []string{""}
			}
			k := 0
			for _, key := range keys {
				if _, ok := tick.Holding(f.m, n.ID, key); ok {
					continue
				}
				least := math.MaxInt // Math.min of no inputs is Infinity
				for _, l := range ins {
					least = min(least, f.w.LitFor(f.m, l, key))
				}
				k = max(k, least)
			}
			if k > 0 {
				out[n.ID] = [2]int{min(k, n.Delay), n.Delay}
			}
		case form == "Thing" && n.HasDelay:
			k := 0
			for _, i := range f.parkedAt(n.ID) {
				if i.WaitUntil != 0 {
					k = max(k, f.m.Tick-i.Since+1)
				}
			}
			if k > 0 {
				out[n.ID] = [2]int{min(k, n.Delay), n.Delay}
			}
		case n.Kind == tick.KindAny || n.Kind == tick.KindAll:
			key := f.gateKey(n.ID)
			ins := f.w.CauseIn(n.ID)
			out[n.ID] = [2]int{f.litCount(ins, key), len(ins)}
		case n.Kind == tick.KindCount:
			k := 0
			for mk, v := range f.m.Mem { // max: the order does not matter
				if strings.HasPrefix(mk, n.ID+"|") {
					k = max(k, v)
				}
			}
			if k > 0 {
				out[n.ID] = [2]int{k, n.N}
			}
		}
	}
	return out
}

func (f *facts) litCount(ins []*tick.LinkInfo, key string) int {
	c := 0
	for _, l := range ins {
		if tick.Lit(f.m, l, key) {
			c++
		}
	}
	return c
}

// gateKey is the key a gate's live count and its inputs read: the world's (""), else the live key furthest on (the
// most inputs that read true now), the first in item order on a tie.
func (f *facts) gateKey(id string) string {
	if f.scope[id] == tick.ScopeWorld || len(f.live) == 0 {
		return ""
	}
	ins := f.w.CauseIn(id)
	best := f.live[0]
	for _, key := range f.live[1:] {
		if f.litCount(ins, key) > f.litCount(ins, best) {
			best = key
		}
	}
	return best
}

// nodeStates is each node's state: win or fail (an item ended here), yourTurn, waiting, held, else idle.
func (f *facts) nodeStates() map[string]string {
	gates := f.gates()
	out := map[string]string{}
	for i := range f.w.Nodes {
		n := &f.w.Nodes[i]
		var at []tick.Item
		ending := ""
		for _, it := range f.m.Items {
			if it.At == n.ID {
				at = append(at, it)
				if ending == "" {
					ending = it.Ending
				}
			}
		}
		_, counting := f.counts[n.ID]
		switch {
		case ending != "":
			out[n.ID] = ending
		case slices.Contains(gates, n.ID) && len(f.turnAt(n.ID)) > 0:
			out[n.ID] = "yourTurn"
		case slices.ContainsFunc(at, func(it tick.Item) bool { return len(f.amberOf(it)) > 0 }) || (n.Kind == tick.KindWait && counting):
			out[n.ID] = "waiting"
		case tick.Told(n.Kind) && f.claimed(n.ID):
			out[n.ID] = "held"
		default:
			out[n.ID] = "idle"
		}
	}
	return out
}

func (f *facts) claimed(id string) bool {
	return slices.ContainsFunc(f.m.Claims, func(c tick.Claim) bool { return c.Node == id })
}

// readingOrder: flow order from the nodes no flow enters (breadth first, links in order), then the rest.
func (f *facts) readingOrder() []string {
	var out, queue []string
	seen := map[string]bool{}
	for _, n := range f.w.Nodes {
		from, into := false, false
		for _, l := range f.w.Links {
			if l.Kind == tick.EdgeFlow {
				from = from || l.A == n.ID
				into = into || l.B == n.ID
			}
		}
		if from && !into {
			queue = append(queue, n.ID)
		}
	}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
		for _, l := range f.w.Links {
			if l.Kind == tick.EdgeFlow && l.A == id {
				queue = append(queue, l.B)
			}
		}
	}
	for _, n := range f.w.Nodes {
		if !seen[n.ID] {
			out = append(out, n.ID)
		}
	}
	return out
}

var stateWord = map[string]string{"idle": "idle", "held": "on", "waiting": "waiting", "yourTurn": "your turn", "win": "done", "fail": "failed"}

func (f *facts) nodeView(n *tick.NodeInfo, state string, label func(string) string, o Opts, draws []ItemView) NodeView {
	id := n.ID
	count, counted := f.counts[id]
	gate := n.Kind == tick.KindAny || n.Kind == tick.KindAll
	need := f.w.NeedOf(n)
	nv := NodeView{ID: id, Label: label(id), State: state, Flags: o.Flags[id]}
	if counted {
		nv.Count = itoa(count[0]) + "/" + itoa(count[1])
	}
	if gate {
		nv.Gate, nv.Need, nv.Needs = true, "≥"+itoa(need), need
		key := f.gateKey(id)
		for _, l := range f.w.CauseIn(id) {
			_, on := tick.Holding(f.m, l.A, key)
			nv.Inputs = append(nv.Inputs, Input{ID: l.A, Link: l.ID, Label: label(l.A), On: on, Not: l.Not})
		}
	}
	if n.Kind == tick.KindClock && n.Period > 0 {
		nv.Pulse = Pulse{n.Period, f.m.Tick + 1 + ((n.Phase-f.m.Tick-1)%n.Period+n.Period)%n.Period}
	}
	nv.Gloss, nv.HasGloss = o.Words["gloss/"+id]
	nv.Switch = f.w.Switchable(id, f.scope)
	if nv.Switch {
		nv.Flags |= FlagSwitch
	}
	on := f.claimed(id)
	nv.On = on
	var presses []string
	for _, l := range f.w.Links {
		if l.Kind == tick.EdgeWish && l.A == id {
			presses = append(presses, label(l.B))
		}
	}
	switch {
	case nv.Switch:
	case nv.Pulse.Every > 0:
		nv.Detail = "pulses every " + itoa(nv.Pulse.Every) + " ticks, next at tick " + itoa(nv.Pulse.Next)
		if on {
			nv.Detail = "on, " + nv.Detail
		}
	case len(presses) > 0:
		nv.Detail = "presses " + strings.Join(presses, " or ")
	default:
		nv.Detail = f.detail(n, state, count, counted, gate, need, label, o.Words, draws)
	}
	if nv.Switch {
		nv.Caption = nv.Label + ": switch off"
		if on {
			nv.Caption = nv.Label + ": switch on"
		}
	} else {
		nv.Caption = nv.Label + ": " + nv.Detail
	}
	return nv
}

func (f *facts) detail(n *tick.NodeInfo, state string, count [2]int, counted, gate bool, need int, label func(string) string, words map[string]string, draws []ItemView) string {
	id := n.ID
	var here []ItemView
	for _, d := range draws {
		if d.Node == id {
			here = append(here, d)
		}
	}
	slices.SortStableFunc(here, func(x, y ItemView) int { return x.Stack - y.Stack })
	var keys []string
	if state == "held" {
		for _, c := range f.m.Claims {
			if c.Node == id && c.Key != "" {
				keys = append(keys, Chip(c.Key))
			}
		}
	} else {
		for _, d := range here {
			keys = append(keys, Chip(d.Key))
		}
	}
	word := stateWord[state]
	if w, ok := words[state]; ok {
		word = w
	}
	if state == "idle" && len(here) > 0 {
		word = "at rest"
	}
	if state == "idle" && counted && len(here) == 0 {
		word = ""
	}
	keys = uniq(keys)
	slices.Sort(keys)
	var head []string
	for _, s := range append([]string{word}, keys...) {
		if s != "" {
			head = append(head, s)
		}
	}
	type heldItem struct {
		it    tick.Item
		next  bool
		words []string
	}
	var held []heldItem
	if state == "waiting" {
		for _, it := range f.m.Items {
			if it.At == id {
				next, w, _ := f.heldWords(it, f.heldBy(it), label)
				held = append(held, heldItem{it, next, w})
			}
		}
	}
	said := func(next bool) []string {
		var out []string
		for _, h := range held {
			if h.next == next {
				out = append(out, h.words...)
			}
		}
		return uniq(out)
	}
	until, next := said(false), said(true)
	var leaving []string
	for _, h := range held {
		if h.next {
			leaving = append(leaving, Chip(tick.KeyOf(h.it)))
		}
	}
	who := ""
	if len(leaving) < len(held) {
		who = strings.Join(leaving, " ") + " "
	}
	out := []string{strings.Join(head, " ")}
	if counted {
		s := itoa(count[0]) + " of " + itoa(count[1])
		if gate {
			s += " (needs " + itoa(need) + ")"
		}
		out = append(out, s)
	}
	if len(until) > 0 {
		out = append(out, "until "+strings.Join(until, " or "))
	}
	if len(next) > 0 {
		out = append(out, who+leaveWords(next, ""))
	}
	var parts []string
	for _, s := range out {
		if s != "" {
			parts = append(parts, s)
		}
	}
	return strings.Join(parts, ", ")
}

// uniq drops repeats, keeping the first of each (a JS Set's order).
func uniq(xs []string) []string {
	var out []string
	for _, x := range xs {
		if !slices.Contains(out, x) {
			out = append(out, x)
		}
	}
	return out
}
