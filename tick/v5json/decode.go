// Package v5json reads v5 world JSON into tick's nodes, edges and marking. It uses encoding/json, so tick never
// imports it: it is for Go hosts and tests, not the wasm path.
package v5json

import (
	"encoding/json"
	"math"
	"slices"
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

// CodeDecode is the fault code of everything Decode refuses before tick.Load sees the world.
const CodeDecode = "decode"

type world struct {
	V, Tick, Seq, TickSeconds *float64
	Nodes                     []node
	Links                     []link
	Items                     []item
	Claims                    []claim
	Fell                      []string
	Mem                       map[string]float64
}

type node struct {
	ID, Form  string
	Behaviour *string
	Label     *string
	X, Z      *float64
	Params    map[string]float64
	Outcome   *string
	Prompt    *string
	Route     *string
	Subject   *string
	Start     *string
}

type link struct {
	ID, Kind, A, B string
	When           []string
	From           *string
	Bump, Not      *bool
	Authority      *string
}

type item struct {
	Subject, At, From string
	Version, Since    *float64
	Arrive, WaitUntil *float64
	Ending            *string
}

type claim struct {
	Node  string
	Key   *string
	Since *float64
}

// Load decodes a v5 world and runs it through tick.Load.
func Load(b []byte) (*graph.Graph, tick.Marking, error) {
	ns, es, m, err := Decode(b)
	if err != nil {
		return nil, tick.Marking{}, err
	}
	return tick.Load(ns, es, m)
}

// fields are the names each object takes, spelled exactly.
var fields = map[string][]string{
	"world":  {"v", "tick", "seq", "tickSeconds", "nodes", "links", "items", "claims", "fell", "mem"},
	"nodes":  {"id", "form", "behaviour", "label", "x", "z", "params", "outcome", "prompt", "route", "subject", "start"},
	"links":  {"id", "kind", "a", "b", "when", "from", "bump", "not", "authority"},
	"items":  {"subject", "version", "at", "since", "from", "arrive", "waitUntil", "ending"},
	"claims": {"node", "key", "since"},
}

// strict holds the JSON to what v5 does and encoding/json does not: null is a value v5 refuses (encoding/json reads it
// as absent), and a field name is case-sensitive (encoding/json folds case).
func strict(b []byte, bad func(at, say string)) {
	var doc map[string]any
	if json.Unmarshal(b, &doc) != nil {
		return // the typed decode reports it
	}
	var nulls func(at string, v any)
	nulls = func(at string, v any) {
		switch x := v.(type) {
		case nil:
			bad(at, "null is not a value")
		case map[string]any:
			for k, e := range x {
				nulls(at+"."+k, e)
			}
		case []any:
			for i, e := range x {
				nulls(at+"["+strconv.Itoa(i)+"]", e)
			}
		}
	}
	names := func(at, kind string, o map[string]any) {
		for k := range o {
			if i := slices.IndexFunc(fields[kind], func(f string) bool { return f != k && strings.EqualFold(f, k) }); i >= 0 {
				bad(at, k+" must be spelled "+fields[kind][i])
			}
		}
	}
	nulls("", doc)
	names("", "world", doc)
	for kind := range fields {
		list, _ := doc[kind].([]any)
		for i, e := range list {
			if o, ok := e.(map[string]any); ok {
				names(kind+"["+strconv.Itoa(i)+"]", kind, o)
			}
		}
	}
}

// Decode turns v5 JSON into what tick.Load takes, with ord set from each array index. It refuses link ids that are not
// derived (tick.LinkID), a link field the kind does not take (graph refuses the attr) and any number that is not an
// integer where v5 wants one. It normalizes away params:{} and when:[] (v5 accepts them and they mean nothing), so such
// a world does not export byte-equal to its input; null is refused wherever it stands, as are field names in the wrong case (encoding/json would take them). The rules past decoding are Load's.
func Decode(b []byte) ([]graph.Node, []graph.Edge, tick.Marking, error) {
	var w world
	var fs []*graph.Fault
	bad := func(at, say string) { fs = append(fs, &graph.Fault{Code: CodeDecode, At: at, Say: say}) }
	if err := json.Unmarshal(b, &w); err != nil {
		return nil, nil, tick.Marking{}, &graph.Fault{Code: CodeDecode, Say: err.Error()}
	}
	strict(b, bad)
	num := func(p *float64, at string) int {
		if p == nil || *p != math.Trunc(*p) || math.Abs(*p) > 1<<53 {
			bad(at, "must be an integer")
			return 0
		}
		return int(*p)
	}
	opt := func(p *float64, at string) int { // 0 is absent: v5 never writes it
		if p == nil {
			return 0
		}
		if v := num(p, at); v >= 1 {
			return v
		}
		bad(at, "must be an integer >= 1")
		return 0
	}
	if w.V == nil || *w.V != 5 {
		bad("v", "v must be 5")
	}
	if w.Nodes == nil || w.Links == nil || w.Items == nil || w.Claims == nil || w.Fell == nil || w.Mem == nil {
		bad("", "nodes, links, items, claims, fell and mem are required")
	}
	m := tick.Marking{Tick: num(w.Tick, "tick"), Seq: num(w.Seq, "seq"), TickSeconds: num(w.TickSeconds, "tickSeconds"), Fell: w.Fell}

	forms := map[[2]string]string{}
	for _, k := range tick.Schema.Nodes {
		f, bh := tick.Form(k.Name)
		forms[[2]string{f, bh}] = k.Name
	}
	var ns []graph.Node
	for i, n := range w.Nodes {
		at := "nodes[" + strconv.Itoa(i) + "] " + n.ID
		bh := ""
		if n.Behaviour != nil {
			if bh = *n.Behaviour; bh == "" {
				bad(at, "behaviour is a name, or absent")
			}
		}
		kind, ok := forms[[2]string{n.Form, bh}]
		if !ok {
			bad(at, "a "+n.Form+" cannot be "+bh)
		}
		a := map[string]string{tick.AttrOrd: strconv.Itoa(i)}
		for k, v := range map[string]*string{tick.AttrLabel: n.Label, tick.AttrOutcome: n.Outcome, tick.AttrPrompt: n.Prompt,
			tick.AttrRoute: n.Route, tick.AttrSubject: n.Subject, tick.AttrStart: n.Start} {
			if v != nil {
				a[k] = *v
			}
		}
		for k, v := range map[string]*float64{tick.AttrX: n.X, tick.AttrZ: n.Z} {
			if v == nil {
				continue
			}
			if s, ok := tick.JSNum(*v); ok {
				a[k] = s
			} else {
				bad(at, k+" is not a plain JS number")
			}
		}
		for k, v := range n.Params {
			if !slices.Contains([]string{tick.AttrCapacity, tick.AttrDelay, tick.AttrK, tick.AttrN, tick.AttrPeriod, tick.AttrPhase}, k) {
				bad(at, "params."+k+" is not a param")
			} else if v != math.Trunc(v) || math.Abs(v) > 1<<53 {
				bad(at, "params."+k+" must be an integer")
			} else {
				a[k] = strconv.Itoa(int(v))
			}
		}
		ns = append(ns, graph.Node{ID: n.ID, Kind: kind, Attrs: a})
	}
	var es []graph.Edge
	for i, l := range w.Links {
		e := graph.Edge{Kind: l.Kind, A: l.A, B: l.B, Attrs: map[string]string{tick.AttrOrd: strconv.Itoa(i)}}
		at := "links[" + strconv.Itoa(i) + "] " + l.ID
		if l.ID != tick.LinkID(e) {
			bad(at, "a link id is derived: "+tick.LinkID(e))
		}
		if len(l.When) > 0 {
			if slices.ContainsFunc(l.When, func(s string) bool { return strings.Contains(s, ",") }) {
				bad(at, "a when term holds no comma")
			}
			e.Attrs[tick.AttrWhen] = strings.Join(l.When, ",")
		}
		if l.From != nil {
			e.Attrs[tick.AttrFrom] = *l.From
		}
		if l.Authority != nil {
			e.Attrs[tick.AttrAuthority] = *l.Authority
		}
		for k, v := range map[string]*bool{tick.AttrBump: l.Bump, tick.AttrNot: l.Not} {
			if v == nil {
				continue
			}
			if *v {
				e.Attrs[k] = "true"
			} else {
				bad(at, k+" is true")
			}
		}
		es = append(es, e)
	}
	for i, it := range w.Items {
		at := "items[" + strconv.Itoa(i) + "]"
		m.Items = append(m.Items, tick.Item{
			Subject: it.Subject, Version: num(it.Version, at+".version"), At: it.At, Since: num(it.Since, at+".since"), From: it.From,
			Arrive: opt(it.Arrive, at+".arrive"), WaitUntil: opt(it.WaitUntil, at+".waitUntil")})
		if it.Ending != nil {
			m.Items[i].Ending = *it.Ending
			if *it.Ending == "" {
				bad(at, "ending is win or fail")
			}
		}
	}
	for i, c := range w.Claims {
		at := "claims[" + strconv.Itoa(i) + "]"
		if c.Key == nil {
			bad(at, "key is required")
			continue
		}
		m.Claims = append(m.Claims, tick.Claim{Node: c.Node, Key: *c.Key, Since: num(c.Since, at+".since")})
	}
	if len(w.Mem) > 0 {
		m.Mem = map[string]int{}
		for k, v := range w.Mem {
			m.Mem[k] = num(&v, "mem."+k)
		}
	}
	if len(fs) > 0 {
		return nil, nil, tick.Marking{}, tick.JoinFaults(fs)
	}
	return ns, es, m, nil
}
