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

// Routes names the routing rules a place may route by; "" is first-fit. Check refuses any other name.
var Routes = []string{"first-fit", "least-loaded"}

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

// jsSpace is ECMAScript's WhiteSpace and LineTerminator set, which JS \s matches (Go's \s is narrower).
func jsSpace(r rune) bool {
	switch {
	case r >= 0x09 && r <= 0x0d, r == ' ', r == 0xa0, r == 0x1680, r >= 0x2000 && r <= 0x200a,
		r == 0x2028, r == 0x2029, r == 0x202f, r == 0x205f, r == 0x3000, r == 0xfeff:
		return true
	}
	return false
}

// isSubject is /^[^@\s]+$/.
func isSubject(s string) bool {
	return s != "" && !strings.ContainsFunc(s, func(r rune) bool { return r == '@' || jsSpace(r) })
}

// parseKey is /^([^@\s]+)(?:@([1-9]\d*))?$/: the subject, the version text ("" when absent).
func parseKey(s string) (subject, version string, ok bool) {
	subject = s
	if i := strings.IndexByte(s, '@'); i >= 0 {
		subject, version = s[:i], s[i+1:]
		if version == "" || version[0] == '0' || strings.ContainsFunc(version, func(r rune) bool { return r < '0' || r > '9' }) {
			return "", "", false
		}
	}
	return subject, version, isSubject(subject)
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

// Step is one tick: Ingest, Arrive, Derive, Route, Revoke (R2). Pure: g and m are never changed. Every read sees
// m (the end of t-1); everything written is of tick t = m.Tick+1. Like v5 it does not validate: (g, m) is valid by
// construction. Strings compare by byte; JS compares by UTF-16 code unit.
// ponytail: byte order; add a jsLess helper if a subject ever holds astral characters beside U+E000..U+FFFF.
func Step(g *graph.Graph, m Marking, wishes []Wish) (Marking, []Event) {
	w := Index(g)
	t := m.Tick + 1
	var events []Event
	scope := w.ScopeOf()
	label := func(id string) string {
		if n := w.Node(id); n != nil {
			return n.Label
		}
		return id
	}
	actor := func(id string) Ref { return Ref{Node: id, Tick: t - 1} }
	items := slices.Clone(m.Items)
	raised := map[string]int{} // subject -> its version at the start of the step, once it rose
	risen := map[string]bool{} // the subjects that rose this tick: one rise per subject, from any source
	raise := func(it *Item) {
		if _, ok := raised[it.Subject]; !ok {
			raised[it.Subject] = it.Version
		}
		it.Version++
	}
	// rise at a source (R10): a subject with no item spawns at version 1; one with an item is pushed: its next
	// version comes back to the source and its ending is cleared (from never changes).
	rise := func(source, subject string, by Ref) {
		risen[subject] = true
		ix := slices.IndexFunc(items, func(i Item) bool { return i.Subject == subject })
		again := ix >= 0 && items[ix].Ending != ""
		if ix < 0 {
			items = append(items, Item{Subject: subject, Version: 1, At: source, Since: t, From: source})
			ix = len(items) - 1
		} else {
			it := &items[ix]
			raise(it)
			it.At, it.Since, it.Arrive, it.WaitUntil, it.Ending = source, t, 0, 0, ""
		}
		events = append(events, Event{T: "spawned", Tick: t, Key: KeyOf(items[ix]), At: source, By: by, Again: again})
	}

	// 1. Ingest: wishes in (target, key, actor) order, each checked against m. The sort is stable: ties keep input order.
	switches := map[string]bool{} // world state -> on, this tick
	grants := map[string]string{} // "button|key" -> the actor whose press was granted
	sorted := slices.Clone(wishes)
	slices.SortStableFunc(sorted, byWish)
	for _, wish := range sorted {
		refuse := func(reason string) {
			events = append(events, Event{T: "refused", Tick: t, Wish: wish, Reason: reason})
		}
		target := w.Node(wish.Target)
		if wish.Set != nil { // an owner switch (R6): no wish link, no authority, no key
			switch {
			case target == nil || !w.Switchable(target.ID, scope):
				switch {
				case target != nil && isWhen(target.Kind):
					refuse(wish.Target + " is derived; switch a state")
				case target == nil || target.Kind != KindState:
					refuse(wish.Target + " is not a state")
				default:
					refuse(wish.Target + " is an item's state")
				}
			case wish.Actor != Owner:
				refuse("only the owner switches a state")
			default:
				on := slices.ContainsFunc(m.Claims, func(c Claim) bool { return c.Node == target.ID && c.Key == "" })
				if on != *wish.Set {
					switches[target.ID] = *wish.Set
				}
			}
			continue
		}
		if target != nil && target.Kind == KindState {
			refuse(wish.Target + " is a state: say set")
			continue
		}
		if target == nil || (target.Kind != KindButton && target.Kind != KindSource) {
			refuse(wish.Target + " cannot be pressed")
			continue
		}
		var link *LinkInfo
		for i := range w.Links {
			if l := &w.Links[i]; l.Kind == EdgeWish && l.A == wish.Actor && l.B == wish.Target {
				link = l
				break
			}
		}
		if link == nil {
			refuse(wish.Actor + " cannot press " + target.Label)
			continue
		}
		if target.Kind == KindSource { // a wish-fed source (R10): the press names a subject, or takes the next free number
			if wish.Key != nil && !isSubject(*wish.Key) {
				refuse("a press on a source names a subject")
				continue
			}
			subject := deref(wish.Key)
			for n := 1; wish.Key == nil && subject == ""; n++ {
				if s := strconv.Itoa(n); !slices.ContainsFunc(items, func(i Item) bool { return i.Subject == s }) {
					subject = s
				}
			}
			if risen[subject] {
				refuse("#" + subject + " already rose this tick")
			} else {
				rise(target.ID, subject, actor(wish.Actor))
			}
			continue
		}
		// Every press gives a refusal or a claim: a world button has one claim (no key), an item button one per key.
		if scope[target.ID] == ScopeWorld && wish.Key != nil {
			refuse("a press on " + target.Label + " takes no key")
			continue
		}
		if scope[target.ID] == ScopeItem && wish.Key == nil && link.Authority == "" {
			refuse("a press on " + target.Label + " names an item")
			continue
		}
		var subject, vtext string
		if wish.Key != nil {
			var ok bool
			if subject, vtext, ok = parseKey(*wish.Key); !ok {
				refuse("a key is a subject, or subject@version")
				continue
			}
		}
		key := ""
		if wish.Key == nil {
			if link.Authority != "" {
				here := w.parkedAt(m, link.Authority)
				if len(here) != 1 {
					if len(here) == 0 {
						refuse("nothing is at " + label(link.Authority))
					} else {
						names := make([]string, len(here))
						for i, it := range here {
							names[i] = "#" + it.Subject
						}
						slices.Sort(names)
						refuse("which one: " + strings.Join(names, " or ") + "?")
					}
					continue
				}
				key = KeyOf(here[0])
			}
		} else {
			// The subject's latest version is its item's version: items are never deleted.
			ix := slices.IndexFunc(m.Items, func(i Item) bool { return i.Subject == subject })
			v := math.MaxInt // a version that overflows Atoi is "no item", as JS's float is
			if ix >= 0 && vtext == "" {
				v = m.Items[ix].Version
			} else if n, err := strconv.Atoi(vtext); err == nil {
				v = n
			}
			if ix < 0 || v > m.Items[ix].Version {
				refuse("no item #" + *wish.Key)
				continue
			}
			item := m.Items[ix]
			if v < item.Version {
				refuse("#" + subject + "@" + strconv.Itoa(v) + " was replaced by @" + strconv.Itoa(item.Version))
				continue
			}
			key = KeyOf(item)
			if item.Ending != "" {
				refuse("#" + subject + " has ended")
				continue
			}
			if link.Authority != "" && !slices.ContainsFunc(w.parkedAt(m, link.Authority), func(i Item) bool { return i.Subject == subject }) {
				refuse("#" + subject + " is not at " + label(link.Authority))
				continue
			}
		}
		if _, ok := grants[target.ID+"|"+key]; !ok {
			grants[target.ID+"|"+key] = wish.Actor
		}
	}
	// Cause-fed sources whose input rose at t-1 spawn or push, in node order; the cause is the first input in
	// cause-link order that rose. A rule that keeps holding never rises again, so it spawns once.
	// ponytail: a cause-fed rise has no wish to refuse; a subject that already rose this tick skips it silently.
	for i := range w.Nodes {
		n := &w.Nodes[i]
		if n.Subject == "" {
			continue
		}
		for _, l := range w.causeIn(n.ID) {
			if Rose(m, l.A, "") {
				if !risen[n.Subject] {
					rise(n.ID, n.Subject, Ref{Node: l.A, Tick: t - 1})
				}
				break
			}
		}
	}

	// 2. Arrive: items due at t land, in key order; a delay place sets their timer, an outcome ends them.
	ended := map[string]bool{}
	byKey := make([]int, len(items))
	for i := range byKey {
		byKey[i] = i
	}
	slices.SortStableFunc(byKey, func(a, b int) int { return strings.Compare(KeyOf(items[a]), KeyOf(items[b])) })
	for _, ix := range byKey {
		i := &items[ix]
		if i.Arrive != t {
			continue
		}
		var to *NodeInfo
		for _, l := range w.Links {
			if l.ID == i.At {
				to = w.Node(l.B)
				break
			}
		}
		i.At, i.Since, i.Arrive = to.ID, t, 0
		if to.HasDelay {
			i.WaitUntil = t + to.Delay
		}
		events = append(events, Event{T: "arrived", Tick: t, Key: KeyOf(*i), At: to.ID})
		if to.Outcome != "" {
			i.Ending = to.Outcome
			ended[KeyOf(*i)] = true
			events = append(events, Event{T: "ended", Tick: t, Key: KeyOf(*i), Outcome: to.Outcome})
		}
	}

	// 3. Derive: the claims of t for "" and every key live at the start of the step, from the claims of t-1.
	// A key that ended in Arrive drops its claims by ended and is derived no more.
	var keys []string
	for _, i := range m.Items {
		if i.Ending == "" {
			keys = append(keys, KeyOf(i))
		}
	}
	slices.Sort(keys)
	before := map[string]Claim{}
	for _, c := range m.Claims {
		before[c.Node+"|"+c.Key] = c
	}
	fell := map[string]bool{}
	for _, f := range m.Fell {
		fell[f] = true
	}
	mem := map[string]int{}
	maps.Copy(mem, m.Mem)
	claimKey := func(node, key string) string {
		if scope[node] == ScopeWorld {
			return ""
		}
		return key
	}
	ref := func(node, key string, tick int) Ref { return Ref{Node: node, Key: claimKey(node, key), Tick: tick} }
	// changed: the input's claim switched at t-1, on (it rose) or off (it fell).
	// ponytail: a place input that emptied is not in Fell (told claims only); no preset feeds a place into a gate.
	changed := func(node, key string) bool {
		return Rose(m, node, claimKey(node, key)) || fell[node+"|"+claimKey(node, key)]
	}
	var claims []Claim
	// Claim events come out by node order, then key: the loops below already walk them in that order.
	for ni := range w.Nodes {
		n := &w.Nodes[ni]
		if !Told(n.Kind) {
			continue
		}
		ins := w.causeIn(n.ID)
		ks := keys
		if scope[n.ID] == ScopeWorld {
			ks = []string{""}
		}
		for _, key := range ks {
			was, hadWas := before[n.ID+"|"+key]
			if ended[key] {
				if hadWas {
					events = append(events, Event{T: "claim", Tick: t, Node: n.ID, Key: key, Refs: []Ref{{Key: key, Tick: t}}})
				}
				continue
			}
			on := false
			var by []Ref
			switch n.Kind {
			case KindButton:
				who, ok := grants[n.ID+"|"+key]
				on = ok
				if ok {
					by = []Ref{actor(who)}
				}
			case KindClock:
				on = n.Period != 0 && t%n.Period == n.Phase
			case KindState: // R4a: set by the owner's switch, or by a set input held at t-1; then it latches
				if sw, ok := switches[n.ID]; ok {
					on, by = sw, []Ref{actor(Owner)}
				} else if hadWas {
					on = true
				} else {
					for _, l := range ins {
						if _, ok := Holding(m, l.A, key); ok {
							by = append(by, ref(l.A, key, t-1))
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
					if changed(l.A, key) {
						moved = append(moved, l)
					}
				}
				on = len(ins) > 0 && len(litIns) >= w.NeedOf(n)
				src := moved
				if len(moved) == 0 {
					for _, l := range ins {
						if Lit(m, l, key) == on {
							src = append(src, l)
						}
					}
				}
				for _, l := range src {
					by = append(by, ref(l.A, key, t-1))
				}
			case KindWait:
				// R8: every input read lit at t-1 for delay ticks (LitFor). On: by the input lit last, at the tick
				// it began; off: by the inputs that do not read lit.
				lits := make([]int, len(ins))
				on = len(ins) > 0
				for i, l := range ins {
					lits[i] = w.LitFor(m, l, key)
					on = on && lits[i] >= n.Delay
				}
				if on {
					i := slices.Index(lits, slices.Min(lits))
					tick := 0
					if lits[i] != litInf {
						tick = m.Tick - lits[i] + 1
					}
					by = []Ref{ref(ins[i].A, key, tick)}
				} else {
					for i, l := range ins {
						if lits[i] == 0 {
							by = append(by, ref(l.A, key, t-1))
						}
					}
				}
			case KindCount: // the nth rise of its inputs, per subject; a pushed key keeps its subject's count
				var up *LinkInfo
				for _, l := range ins {
					if Rose(m, l.A, claimKey(l.A, key)) {
						up = l
						break
					}
				}
				subject, _, _ := strings.Cut(key, "@")
				mk := n.ID + "|" + subject
				if up != nil {
					mem[mk]++
					by = []Ref{ref(up.A, key, t-1)}
				}
				on = mem[mk] >= n.N
			}
			if on {
				since := t
				if hadWas {
					since = was.Since
				}
				claims = append(claims, Claim{Node: n.ID, Key: key, Since: since})
			}
			if on != hadWas {
				// A button's own off and a clock carry no by.
				if n.Kind == KindClock || (n.Kind == KindButton && !on) {
					by = nil
				}
				events = append(events, Event{T: "claim", Tick: t, Node: n.ID, Key: key, On: on, Refs: nonNil(by)})
			}
		}
	}

	// 4. Route: parked items in (since, key) order take their first open out-flow, in link order (R11). Terms
	// read t-1; room is counted once, here, and each departure takes one room in its target at once (R9).
	room := map[string]int{}
	for _, n := range w.Nodes {
		if n.HasCap {
			room[n.ID] = n.Capacity - w.occupancy(items, n.ID)
		}
	}
	type way struct {
		link   *LinkInfo
		room   int
		closed []string
	}
	for _, ix := range w.parked(items) {
		item := &items[ix]
		if item.WaitUntil > t {
			continue
		}
		// A queue releases its head only (FIFO): the first item in try order still parked there.
		if n := w.Node(item.At); n != nil && n.Kind == KindQueue && w.head(items, item.At) != ix {
			continue
		}
		key := KeyOf(*item)
		// Each way out with its closed terms and its target's room; the place's rule picks among the open ones.
		var ways []way
		var open []option
		for _, l := range w.WaysOut(*item) {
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
		out := pick(w.Node(item.At).Route, open).link
		// past: the closed terms of the ways before the one taken, in link order.
		past := []string{}
		for _, wy := range ways {
			if wy.link == out {
				break
			}
			past = append(past, wy.closed...)
		}
		if out.Bump {
			raise(item)
		}
		if r, ok := room[out.B]; ok {
			room[out.B] = r - 1
		}
		item.At, item.Since, item.Arrive, item.WaitUntil = out.ID, t, t+1, 0
		events = append(events, Event{T: "departed", Tick: t, Key: KeyOf(*item), Link: out.ID, Arrive: t + 1,
			Via: nonNil(slices.Clone(out.When)), Past: past})
	}

	// 5. Revoke (R12): one event per subject whose version rose, by subject. It lists the claims the old key still
	// holds after Derive (node order, buttons left out), and they all drop. A world claim is never touched.
	subjects := slices.Sorted(maps.Keys(raised))
	gone := map[string]bool{}
	for _, subject := range subjects {
		old := subject + "@" + strconv.Itoa(raised[subject])
		gone[old] = true
		held := []string{}
		for _, c := range claims {
			if n := w.Node(c.Node); c.Key == old && n.Kind != KindButton {
				held = append(held, c.Node+"("+old+")")
			}
		}
		events = append(events, Event{T: "revoked", Tick: t, Subject: subject, Version: raised[subject], Claims: held})
	}
	kept := []Claim{}
	now := map[string]bool{}
	for _, c := range claims {
		if !gone[c.Key] {
			kept = append(kept, c)
			now[c.Node+"|"+c.Key] = true
		}
	}
	// R8: a world fact read by a wait through a not keeps the tick it fell, until it holds again.
	for _, l := range w.Links {
		if l.Kind != EdgeCause || !l.Not || w.Node(l.B).Kind != KindWait {
			continue
		}
		if now[l.A+"|"] {
			delete(mem, "off/"+l.A)
		} else if _, ok := before[l.A+"|"]; ok {
			mem["off/"+l.A] = t
		}
	}
	fellNow := []string{}
	for _, c := range m.Claims {
		if k := c.Node + "|" + c.Key; !now[k] && !slices.Contains(fellNow, k) {
			fellNow = append(fellNow, k)
		}
	}
	return Marking{Tick: t, Seq: m.Seq + len(events), TickSeconds: m.TickSeconds,
		Items: items, Claims: kept, Fell: fellNow, Mem: mem}, events
}
