package present

import (
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

// Card is the why-chain in plain words (R14) and the links it walked, for "why" to light on the map.
type Card struct{ Lines, Links []string }

// heldWord is how a short blocker is held: a Not term was off, anything else was held.
func heldWord(not bool) string {
	if not {
		return " off"
	}
	return " held"
}

// AppendCard writes c as canonical JSON: {"lines":[...],"links":[...]}.
func AppendCard(b []byte, c Card) []byte {
	list := func(b []byte, xs []string) []byte {
		b = append(b, '[')
		for i, x := range xs {
			if i > 0 {
				b = append(b, ',')
			}
			b = graph.AppendString(b, x)
		}
		return append(b, ']')
	}
	b = list(append(b, `{"lines":`...), c.Lines)
	b = list(append(b, `,"links":`...), c.Links)
	return append(b, '}')
}

// WhyCard is the card's why-chain: labels, not ids (words first: an id or a state name -> the text shown); each
// tick once, with its unit; a guard term as "X was on" / "X was off", never "not x"; a claim that switched
// through a NOT link says what each told input did ("because X went off"). For an Entry with a Subject, the item
// card (WhyChain's steps; a parked item that can never leave says so); otherwise ClaimChain's steps from the
// entry. Empty for a subject with no item.
func WhyCard(g *graph.Graph, m tick.Marking, log []tick.Event, what Entry, words map[string]string) Card {
	f := newFacts(g, m, log)
	subject := what.Subject
	var steps []WhyStep
	var item tick.Item
	hasItem := false
	if subject != "" {
		steps = f.whyChain(subject)
		item, hasItem = f.item(subject)
		if !hasItem {
			return Card{}
		}
	} else {
		e := tick.Ref{Node: what.Node, Key: what.Key, Tick: what.Tick}
		if what.Tick < 0 {
			e.Tick = m.Tick
		}
		steps = f.claimChain([]tick.Ref{e})
	}
	if len(steps) == 0 {
		return Card{}
	}
	name := f.labeler(words)
	var first *WhyStep
	if hasItem {
		first = &steps[0]
	}
	// whose names another item's key; this card's item (any version) goes unsaid.
	whose := func(k string) string {
		if k == "" || subjectOf(k) == subject {
			return ""
		}
		return " for " + Chip(k)
	}
	// was is a guard term as it was read at the departure (its ref in the first step): a When of one NOT link as its input.
	was := func(x string, open bool) string {
		node := strings.TrimPrefix(x, "!")
		on := open != strings.HasPrefix(x, "!")
		word := func(on bool) string {
			if on {
				return " was on"
			}
			return " was off"
		}
		for _, r := range first.By {
			if r.Node != node {
				continue
			}
			s, ok := f.notInput(node, func(id string) bool { on, _, _ := f.claimAt(id, f.claimKey(id, r.Key), r.Tick); return on })
			if ok {
				return name(s) + word(!on)
			}
			break
		}
		return name(node) + word(on)
	}
	var links []string
	seen := map[string]bool{}
	addLink := func(id string) {
		if !seen[id] {
			seen[id] = true
			links = append(links, id)
		}
	}
	var lines []string
	rest := steps
	tk := func(t int) string { return "tick " + itoa(t) }

	switch {
	case hasItem && first.Parked:
		bs := first.Blockers
		for _, l := range f.w.WaysOut(item) {
			addLink(l.ID)
		}
		amber := f.amberOf(item)
		var held, terms []tick.Blocker
		for _, b := range bs {
			if b.T != "none" {
				held = append(held, b)
			}
		}
		next, words, terms := f.heldWords(item, held, name)
		// The claim lines explain the terms the head names, as of the tick it reads them: an opened term now (went on
		// at this tick), a closed one at the last Route (whyChain's walk, which also walks the terms already open).
		at := m.Tick - 1
		if next {
			at = m.Tick
		}
		var entries []tick.Ref
		for _, b := range terms {
			if b.T == "term" {
				entries = append(entries, tick.Ref{Node: b.Node, Key: tick.KeyOf(item), Tick: at})
			}
		}
		rest = f.claimChain(entries)
		stuck, none := false, false
		for _, b := range amber {
			stuck = stuck || b.T == "none"
		}
		for _, b := range bs {
			none = none || b.T == "none"
		}
		how := "rests"
		if stuck {
			how = "is stuck"
		} else if len(amber) > 0 {
			how = "waits"
		}
		line := "#" + subject + " " + how + " at " + name(item.At) + " since " + tk(item.Since)
		switch {
		case stuck:
			line += ": no way out"
		case next:
			line += ", " + leaveWords(words, "")
		case len(words) > 0:
			line += ", until " + strings.Join(words, ", or ")
		}
		// No way out says it already; a place no flow leaves is where an item stays (amberOf), not news.
		if !none && !f.canLeave(item) {
			line += "; it can never leave"
		}
		lines = append(lines, line)
	case hasItem:
		rest = steps[1:]
		link := f.w.Link(item.At)
		var where string
		switch {
		case link != nil:
			where = "is on the way from " + name(link.A) + " to " + name(link.B) + " since " + tk(item.Since)
		case item.Ending != "":
			where = "reached " + name(item.At) + " at " + tk(item.Since)
		default:
			where = "is at " + name(item.At) + " at " + tk(item.Since)
		}
		line := "#" + subject + " " + where
		if d := first.Departed; d != nil {
			addLink(d.Link)
			var from string
			if l := f.w.Link(d.Link); l != nil {
				from = l.A
			}
			if link == nil {
				if d.Tick+1 == item.Since {
					line += ", from " + name(from)
				} else {
					line += ", left " + name(from) + " at " + tk(d.Tick)
				}
			}
			if len(d.Via) > 0 {
				var ws []string
				for _, x := range d.Via {
					ws = append(ws, was(x, true))
				}
				line += ": let through because " + strings.Join(ws, " and ")
			}
			if len(d.Past) > 0 {
				var ws []string
				for _, x := range d.Past {
					ws = append(ws, was(x, false))
				}
				line += "; an earlier way was shut because " + strings.Join(ws, " and ")
			}
		}
		lines = append(lines, line)
	}

	// refName is a ref r that switched at, in words; an actor switched a state, and pressed anything else.
	refName := func(r tick.Ref, at string) string {
		if r.Node == "" {
			return "its item ended"
		}
		state := false // at is a state: its actors switched it
		if s := f.w.Node(at); s != nil && s.Kind == tick.KindState {
			state = true
		}
		if r.Node == tick.Owner {
			if state {
				return "you switched it"
			}
			return "you pressed it"
		}
		n := f.w.Node(r.Node)
		if n == nil || (f.isActor(r.Node) && !tick.Told(n.Kind)) {
			if state {
				return name(r.Node) + " switched it"
			}
			return name(r.Node) + " pressed it"
		}
		if !tick.Told(n.Kind) {
			if r.Key != "" {
				return Chip(r.Key) + " sat at " + name(r.Node)
			}
			return "an item sat at " + name(r.Node)
		}
		return name(r.Node) + whose(r.Key)
	}
	for _, st := range rest {
		for _, r := range st.By {
			for _, l := range f.w.Links {
				if l.Kind == tick.EdgeCause && l.A == r.Node && l.B == st.Node {
					addLink(l.ID)
					break
				}
			}
		}
		who := name(st.Node) + whose(st.Key)
		switch {
		case st.Never:
			var parts []string
			for _, mi := range st.Missing {
				switch {
				case mi.Short:
					parts = append(parts, name(mi.Ref.Node)+heldWord(mi.Not)+" only "+itoa(mi.Held)+" of "+itoa(mi.Delay)+" ticks")
				case mi.Not:
					parts = append(parts, name(mi.Ref.Node)+whose(mi.Ref.Key)+" is on")
				default:
					parts = append(parts, name(mi.Ref.Node)+whose(mi.Ref.Key)+" is off")
				}
			}
			line := who + " never went on"
			if len(parts) > 0 {
				line += ": " + strings.Join(parts, ", ")
			}
			lines = append(lines, line)
		case st.Tick == 0 && len(st.By) == 0:
			lines = append(lines, who+" is on from the start")
		default:
			causes := make([]string, len(st.By))
			for i, r := range st.By {
				causes[i] = refName(r, st.Node)
			}
			actor := len(causes) == 1 && (strings.HasSuffix(causes[0], "switched it") || strings.HasSuffix(causes[0], "pressed it") ||
				strings.HasSuffix(causes[0], "ended"))
			// Through a NOT link the input's own switch is the cause, so each told input says what it did.
			not := false
			for _, r := range st.By {
				for _, l := range f.w.Links {
					not = not || (l.Kind == tick.EdgeCause && l.A == r.Node && l.B == st.Node && l.Not)
				}
			}
			did := func(i int) string {
				r := st.By[i]
				if n := f.w.Node(r.Node); n == nil || !tick.Told(n.Kind) {
					return causes[i]
				}
				on, at, ok := f.claimAt(r.Node, r.Key, r.Tick)
				verb, state := " was ", " off"
				if ok && at == r.Tick {
					verb = " went "
				}
				if on {
					state = " on"
				}
				return causes[i] + verb + state[1:]
			}
			onoff := "off"
			if st.On {
				onoff = "on"
			}
			line := who + " went " + onoff + " at " + tk(st.Tick)
			switch {
			case len(causes) == 0:
			case actor:
				line += ": " + causes[0]
			case not:
				var ds []string
				for i := range st.By {
					ds = append(ds, did(i))
				}
				line += ", because " + strings.Join(ds, " and ")
			default:
				line += ", because of " + strings.Join(causes, " and ")
			}
			lines = append(lines, line)
		}
	}
	return Card{Lines: lines, Links: links}
}
