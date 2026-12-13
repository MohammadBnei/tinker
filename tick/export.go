package tick

import (
	"cmp"
	"slices"
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// forms maps a node kind to its v5 form and behaviour ("" for none).
var forms = map[string][2]string{
	KindThing: {"Thing", ""}, KindSource: {"Thing", "press"}, KindState: {"Thing", "state"}, KindQueue: {"Store", "queue"},
	KindButton: {"When", "press"}, KindAny: {"When", "any"}, KindAll: {"When", "all"}, KindClock: {"When", "clock"},
	KindCount: {"When", "count"}, KindWait: {"When", "wait"},
}

// Form is a node kind's v5 form and behaviour.
func Form(kind string) (form, behaviour string) { f := forms[kind]; return f[0], f[1] }

// inOrder returns the nodes and edges in declaration order (the ord attr), which graph's id and key order loses.
// ponytail: rebuilt per call, O(n log n); cache per *graph.Graph if a big hall world shows it.
func inOrder(g *graph.Graph) ([]graph.Node, []graph.Edge) {
	ns := slices.Clone(g.Nodes())
	es := slices.Clone(g.Edges())
	byOrd := func(a, b map[string]string) int { return cmp.Compare(ordOf(a), ordOf(b)) }
	slices.SortStableFunc(ns, func(a, b graph.Node) int { return byOrd(a.Attrs, b.Attrs) })
	slices.SortStableFunc(es, func(a, b graph.Edge) int { return byOrd(a.Attrs, b.Attrs) })
	return ns, es
}

// sep writes the comma a list or object needs before its next entry.
func sep(b []byte) []byte {
	if c := b[len(b)-1]; c != '{' && c != '[' {
		b = append(b, ',')
	}
	return b
}

func key(b []byte, k string) []byte {
	b = graph.AppendString(sep(b), k)
	return append(b, ':')
}

func strList(b []byte, l []string) []byte {
	b = append(b, '[')
	for _, s := range l {
		b = graph.AppendString(sep(b), s)
	}
	return append(b, ']')
}

// optStr writes attr k of a as a string field, when it is there.
func optStr(b []byte, a map[string]string, k string) []byte {
	if s, ok := a[k]; ok {
		b = graph.AppendString(key(b, k), s)
	}
	return b
}

// ExportV5 writes the world and its marking as canonical v5 JSON: keys sorted, arrays and objects always written,
// optional fields left out when absent, nodes and links in ord order. No encoding/json: it is hand-written so the
// core stays small. The graph and marking must have passed Load (x, z and the params are written as the text they hold).
// ponytail: mem keys sort by byte; JS sorts by UTF-16 code unit. They differ only for astral against U+E000+ characters.
func ExportV5(g *graph.Graph, m Marking) []byte {
	ns, es := inOrder(g)
	b := append(make([]byte, 0, 4096), '{')
	b = appendClaims(b, m)
	b = strList(key(b, "fell"), m.Fell)
	b = appendItems(b, m)
	b = append(key(b, "links"), '[')
	for _, e := range es {
		a := e.Attrs
		b = append(sep(b), '{')
		b = graph.AppendString(key(b, "a"), e.A)
		b = optStr(b, a, AttrAuthority)
		b = graph.AppendString(key(b, "b"), e.B)
		if _, ok := a[AttrBump]; ok {
			b = append(key(b, "bump"), "true"...)
		}
		b = optStr(b, a, AttrFrom)
		b = graph.AppendString(key(b, "id"), LinkID(e))
		b = graph.AppendString(key(b, "kind"), e.Kind)
		if _, ok := a[AttrNot]; ok {
			b = append(key(b, "not"), "true"...)
		}
		if w, ok := a[AttrWhen]; ok {
			b = strList(key(b, "when"), strings.Split(w, ","))
		}
		b = append(b, '}')
	}
	b = append(b, ']')
	b = appendMem(b, m)
	b = append(key(b, "nodes"), '[')
	for _, n := range ns {
		a := n.Attrs
		form, beh := Form(n.Kind)
		b = append(sep(b), '{')
		if beh != "" {
			b = graph.AppendString(key(b, "behaviour"), beh)
		}
		b = graph.AppendString(key(b, "form"), form)
		b = graph.AppendString(key(b, "id"), n.ID)
		b = optStr(b, a, AttrLabel)
		b = optStr(b, a, AttrOutcome)
		var ps []string
		for _, k := range []string{AttrCapacity, AttrDelay, AttrK, AttrN, AttrPeriod, AttrPhase} {
			if v, ok := a[k]; ok {
				ps = append(ps, k, v)
			}
		}
		if len(ps) > 0 {
			b = append(key(b, "params"), '{')
			for i := 0; i < len(ps); i += 2 {
				b = append(append(graph.AppendString(sep(b), ps[i]), ':'), ps[i+1]...)
			}
			b = append(b, '}')
		}
		b = optStr(b, a, AttrPrompt)
		b = optStr(b, a, AttrRoute)
		b = optStr(b, a, AttrStart)
		b = optStr(b, a, AttrSubject)
		b = append(key(b, "x"), a[AttrX]...)
		b = append(key(b, "z"), a[AttrZ]...)
		b = append(b, '}')
	}
	b = append(b, ']')
	b = strconv.AppendInt(key(b, "seq"), int64(m.Seq), 10)
	b = strconv.AppendInt(key(b, "tick"), int64(m.Tick), 10)
	b = strconv.AppendInt(key(b, "tickSeconds"), int64(m.TickSeconds), 10)
	b = append(key(b, "v"), '5')
	return append(b, '}')
}

func appendClaims(b []byte, m Marking) []byte {
	b = append(key(b, "claims"), '[')
	for _, c := range m.Claims {
		b = append(key(append(sep(b), '{'), "key"), graph.AppendString(nil, c.Key)...)
		b = append(key(b, "node"), graph.AppendString(nil, c.Node)...)
		b = strconv.AppendInt(key(b, "since"), int64(c.Since), 10)
		b = append(b, '}')
	}
	b = append(b, ']')
	return b
}

func appendItems(b []byte, m Marking) []byte {
	b = append(key(b, "items"), '[')
	for _, it := range m.Items {
		b = append(sep(b), '{')
		if it.Arrive != 0 {
			b = strconv.AppendInt(key(b, "arrive"), int64(it.Arrive), 10)
		}
		b = graph.AppendString(key(b, "at"), it.At)
		if it.Ending != "" {
			b = graph.AppendString(key(b, "ending"), it.Ending)
		}
		b = graph.AppendString(key(b, "from"), it.From)
		b = strconv.AppendInt(key(b, "since"), int64(it.Since), 10)
		b = graph.AppendString(key(b, "subject"), it.Subject)
		b = strconv.AppendInt(key(b, "version"), int64(it.Version), 10)
		if it.WaitUntil != 0 {
			b = strconv.AppendInt(key(b, "waitUntil"), int64(it.WaitUntil), 10)
		}
		b = append(b, '}')
	}
	b = append(b, ']')
	return b
}

func appendMem(b []byte, m Marking) []byte {
	b = append(key(b, "mem"), '{')
	mk := make([]string, 0, len(m.Mem))
	for k := range m.Mem {
		mk = append(mk, k)
	}
	slices.Sort(mk)
	for _, k := range mk {
		b = strconv.AppendInt(append(graph.AppendString(sep(b), k), ':'), int64(m.Mem[k]), 10)
	}
	b = append(b, '}')
	return b
}

// ExportMarking writes the moving state alone, as the story files read it: {claims, fell, items, mem, seq, tick}.
func ExportMarking(m Marking) []byte {
	b := appendClaims(append(make([]byte, 0, 1024), '{'), m)
	b = appendMem(appendItems(strList(key(b, "fell"), m.Fell), m), m)
	b = strconv.AppendInt(key(b, "seq"), int64(m.Seq), 10)
	b = strconv.AppendInt(key(b, "tick"), int64(m.Tick), 10)
	return append(b, '}')
}

func appendRef(b []byte, r Ref) []byte {
	b = graph.AppendString(key(append(b, '{'), "key"), r.Key)
	b = graph.AppendString(key(b, "node"), r.Node)
	b = strconv.AppendInt(key(b, "tick"), int64(r.Tick), 10)
	return append(b, '}')
}

// AppendWish writes a wish as canonical JSON: actor, key and set when present, target.
func AppendWish(b []byte, w Wish) []byte {
	b = graph.AppendString(key(append(b, '{'), "actor"), w.Actor)
	if w.Key != nil {
		b = graph.AppendString(key(b, "key"), *w.Key)
	}
	if w.Set != nil {
		b = append(key(b, "set"), strconv.FormatBool(*w.Set)...)
	}
	b = graph.AppendString(key(b, "target"), w.Target)
	return append(b, '}')
}

// ExportEvents writes a step's events as the story files read them: an array of objects with sorted keys, the fields
// each type takes (see Event), empty lists written as [].
func ExportEvents(es []Event) []byte {
	b := []byte{'['}
	for _, e := range es {
		b = append(sep(b), '{')
		str := func(k, v string) { b = graph.AppendString(key(b, k), v) }
		switch e.T {
		case "refused":
			str("reason", e.Reason)
		case "spawned":
			if e.Again {
				b = append(key(b, "again"), "true"...)
			}
			str("at", e.At)
			b = appendRef(key(b, "by"), e.By)
			str("key", e.Key)
		case "arrived":
			str("at", e.At)
			str("key", e.Key)
		case "ended":
			str("key", e.Key)
			str("outcome", e.Outcome)
		case "claim":
			b = append(key(b, "by"), '[')
			for _, r := range e.Refs {
				b = appendRef(sep(b), r)
			}
			b = append(b, ']')
			str("key", e.Key)
			str("node", e.Node)
			b = append(key(b, "on"), strconv.FormatBool(e.On)...)
		case "departed":
			b = strconv.AppendInt(key(b, "arrive"), int64(e.Arrive), 10)
			str("key", e.Key)
			str("link", e.Link)
			b = strList(key(b, "past"), e.Past)
		case "revoked":
			b = strList(key(b, "claims"), e.Claims)
			str("subject", e.Subject)
		}
		str("t", e.T)
		switch e.T {
		case "refused":
			b = strconv.AppendInt(key(b, "tick"), int64(e.Tick), 10)
			b = AppendWish(key(b, "wish"), e.Wish)
		case "departed":
			b = strconv.AppendInt(key(b, "tick"), int64(e.Tick), 10)
			b = strList(key(b, "via"), e.Via)
		case "revoked":
			b = strconv.AppendInt(key(b, "tick"), int64(e.Tick), 10)
			b = strconv.AppendInt(key(b, "version"), int64(e.Version), 10)
		default:
			b = strconv.AppendInt(key(b, "tick"), int64(e.Tick), 10)
		}
		b = append(b, '}')
	}
	return append(b, ']')
}
