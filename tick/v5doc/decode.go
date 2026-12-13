// Package v5doc maps a decoded v5 world document into tick's nodes, edges and marking. The document is what
// json.Unmarshal into any gives (map[string]any, []any, string, float64, bool, nil), so the Go JSON path (tick/v5json)
// and the wasm bridge share one mapping. It imports no encoding/json, fmt, reflect or regexp: it is inside the TinyGo fence.
package v5doc

import (
	"math"
	"slices"
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

// CodeDecode is the fault code of everything Decode refuses before tick.Load sees the world.
const CodeDecode = "decode"

// Load maps a document and runs it through tick.Load.
func Load(doc any) (*graph.Graph, tick.Marking, error) {
	ns, es, m, err := Decode(doc)
	if err != nil {
		return nil, tick.Marking{}, err
	}
	return tick.Load(ns, es, m)
}

// fields are the names each object takes, spelled exactly. A key that differs from one only in ASCII case is refused.
var fields = map[string][]string{
	"world":  {"v", "tick", "seq", "tickSeconds", "nodes", "links", "items", "claims", "fell", "mem"},
	"nodes":  {"id", "form", "behaviour", "label", "x", "z", "params", "outcome", "prompt", "route", "subject", "start"},
	"links":  {"id", "kind", "a", "b", "when", "from", "bump", "not", "authority"},
	"items":  {"subject", "version", "at", "since", "from", "arrive", "waitUntil", "ending"},
	"claims": {"node", "key", "since"},
}

// lower folds ASCII only: no unicode tables, so no strings.EqualFold.
func lower(s string) string {
	b := []byte(s)
	for i, c := range b {
		if c >= 'A' && c <= 'Z' {
			b[i] = c + 32
		}
	}
	return string(b)
}

type dec struct{ fs []*graph.Fault }

// join is the one way a place is built: at is the path of the object (empty at the root), k a field of it.
func join(at, k string) string {
	if at == "" {
		return k
	}
	return at + "." + k
}

func (d *dec) bad(at, say string) {
	d.fs = append(d.fs, &graph.Fault{Code: CodeDecode, At: at, Say: say})
}

// nulls refuses null wherever it stands: v5 has no null.
func (d *dec) nulls(at string, v any) {
	switch x := v.(type) {
	case nil:
		d.bad(at, "null is not a value")
	case map[string]any:
		for k, e := range x {
			d.nulls(join(at, k), e)
		}
	case []any:
		for i, e := range x {
			d.nulls(at+"["+strconv.Itoa(i)+"]", e)
		}
	}
}

// names refuses field names that match a field but for ASCII case.
func (d *dec) names(at, kind string, o map[string]any) {
	for k := range o {
		if i := slices.IndexFunc(fields[kind], func(f string) bool { return f != k && lower(f) == lower(k) }); i >= 0 {
			d.bad(at, k+" must be spelled "+fields[kind][i])
		}
	}
}

// get returns o[k]; a null (already refused by nulls) reads as absent.
func get(o map[string]any, k string) (any, bool) {
	v, ok := o[k]
	return v, ok && v != nil
}

func (d *dec) str(o map[string]any, k, at string) *string {
	v, ok := get(o, k)
	if !ok {
		return nil
	}
	s, ok := v.(string)
	if !ok {
		d.bad(join(at, k), "must be a string")
		return nil
	}
	return &s
}

func (d *dec) text(o map[string]any, k, at string) string { // absent reads as ""
	if p := d.str(o, k, at); p != nil {
		return *p
	}
	return ""
}

func (d *dec) flt(o map[string]any, k, at string) *float64 {
	v, ok := get(o, k)
	if !ok {
		return nil
	}
	f, ok := v.(float64)
	if !ok {
		d.bad(join(at, k), "must be a number")
		return nil
	}
	return &f
}

func (d *dec) flag(o map[string]any, k, at string) *bool {
	v, ok := get(o, k)
	if !ok {
		return nil
	}
	b, ok := v.(bool)
	if !ok {
		d.bad(join(at, k), "must be a boolean")
		return nil
	}
	return &b
}

func (d *dec) arr(o map[string]any, k, at string) ([]any, bool) {
	v, ok := get(o, k)
	if !ok {
		return nil, false
	}
	a, ok := v.([]any)
	if !ok {
		d.bad(join(at, k), "must be an array")
		return nil, false
	}
	return a, true
}

func (d *dec) obj(o map[string]any, k, at string) (map[string]any, bool) {
	v, ok := get(o, k)
	if !ok {
		return nil, false
	}
	m, ok := v.(map[string]any)
	if !ok {
		d.bad(join(at, k), "must be an object")
		return nil, false
	}
	return m, true
}

func (d *dec) strs(o map[string]any, k, at string) ([]string, bool) {
	a, ok := d.arr(o, k, at)
	if !ok {
		return nil, false
	}
	out := make([]string, 0, len(a))
	for i, e := range a {
		if s, ok := e.(string); ok {
			out = append(out, s)
		} else if e != nil {
			d.bad(join(at, k)+"["+strconv.Itoa(i)+"]", "must be a string")
		}
	}
	return out, true
}

// elems returns the objects of a list, refusing the rest.
func (d *dec) elems(w map[string]any, kind string) []map[string]any {
	a, _ := d.arr(w, kind, "")
	out := make([]map[string]any, len(a))
	for i, e := range a {
		at := kind + "[" + strconv.Itoa(i) + "]"
		o, ok := e.(map[string]any)
		if !ok {
			if e != nil {
				d.bad(at, "must be an object")
			}
			continue // null is already faulted; the loops below skip a nil object
		}
		d.names(at, kind, o)
		out[i] = o
	}
	return out
}

// Decode turns a v5 document into what tick.Load takes. The document must be exactly what json.Unmarshal into any gives:
// map[string]any, []any, string, float64, bool and nil. This is the bridge contract: a host that builds the document
// itself uses float64 for every number and []any for every list. An int, a []string or a map[string]string is another
// type and is refused at its place, as a string for a number is, never read as 0 or as empty. It sets ord from each
// array index. It refuses link ids that
// are not derived (tick.LinkID), a link field the kind does not take (graph refuses the attr), any number that is not
// an integer where v5 wants one, a value of the wrong type (a string for a number...), null wherever it stands and
// field names in the wrong case. It normalizes away params:{} and when:[] (v5 accepts them and they mean nothing), so
// such a world does not export byte-equal to its input. The rules past decoding are Load's.
func Decode(doc any) ([]graph.Node, []graph.Edge, tick.Marking, error) {
	d := &dec{}
	w, ok := doc.(map[string]any)
	if !ok {
		return nil, nil, tick.Marking{}, &graph.Fault{Code: CodeDecode, Say: "a world is an object"}
	}
	d.nulls("", w)
	d.names("", "world", w)
	// num reads an integer field; a wrong type is already faulted by flt, so only absence or a fraction is faulted here.
	num := func(o map[string]any, k, at string) int {
		p := d.flt(o, k, at)
		if p == nil {
			if _, ok := get(o, k); !ok {
				d.bad(join(at, k), "must be an integer")
			}
			return 0
		}
		if *p != math.Trunc(*p) || math.Abs(*p) > 1<<53 {
			d.bad(join(at, k), "must be an integer")
			return 0
		}
		return int(*p)
	}
	opt := func(o map[string]any, k, at string) int { // 0 is absent: v5 never writes it
		if _, ok := get(o, k); !ok {
			return 0
		}
		if v := num(o, k, at); v >= 1 {
			return v
		}
		if _, ok := o[k].(float64); ok {
			d.bad(join(at, k), "must be an integer >= 1")
		}
		return 0
	}
	if v := d.flt(w, "v", ""); v == nil {
		if _, ok := get(w, "v"); !ok {
			d.bad("v", "v must be 5")
		}
	} else if *v != 5 {
		d.bad("v", "v must be 5")
	}
	nodes, links, items, claims := d.elems(w, "nodes"), d.elems(w, "links"), d.elems(w, "items"), d.elems(w, "claims")
	fell, _ := d.strs(w, "fell", "")
	mem, _ := d.obj(w, "mem", "")
	for _, k := range []string{"nodes", "links", "items", "claims", "fell", "mem"} { // a wrong type is faulted above
		if _, ok := get(w, k); !ok {
			d.bad("", "nodes, links, items, claims, fell and mem are required")
			break
		}
	}
	m := tick.Marking{Tick: num(w, "tick", ""), Seq: num(w, "seq", ""), TickSeconds: num(w, "tickSeconds", ""), Fell: fell}

	forms := map[[2]string]string{}
	for _, k := range tick.Schema.Nodes {
		f, bh := tick.Form(k.Name)
		forms[[2]string{f, bh}] = k.Name
	}
	var ns []graph.Node
	for i, n := range nodes {
		if n == nil {
			continue
		}
		at := "nodes[" + strconv.Itoa(i) + "]"
		id := d.text(n, "id", at)
		form, bh := d.text(n, "form", at), ""
		if p := d.str(n, "behaviour", at); p != nil {
			if bh = *p; bh == "" {
				d.bad(at, "behaviour is a name, or absent")
			}
		}
		kind, ok := forms[[2]string{form, bh}]
		if !ok {
			d.bad(at, "a "+form+" cannot be "+bh)
		}
		a := map[string]string{tick.AttrOrd: strconv.Itoa(i)}
		for k, f := range map[string]string{"label": tick.AttrLabel, "outcome": tick.AttrOutcome, "prompt": tick.AttrPrompt,
			"route": tick.AttrRoute, "subject": tick.AttrSubject, "start": tick.AttrStart} {
			if v := d.str(n, k, at); v != nil {
				a[f] = *v
			}
		}
		for k, f := range map[string]string{"x": tick.AttrX, "z": tick.AttrZ} {
			if v := d.flt(n, k, at); v != nil {
				if s, ok := tick.JSNum(*v); ok {
					a[f] = s
				} else {
					d.bad(at, f+" is not a plain JS number")
				}
			}
		}
		if ps, ok := d.obj(n, "params", at); ok {
			for k := range ps {
				v := d.flt(ps, k, join(at, "params"))
				if !slices.Contains([]string{tick.AttrCapacity, tick.AttrDelay, tick.AttrK, tick.AttrN, tick.AttrPeriod, tick.AttrPhase}, k) {
					d.bad(join(at, "params"), k+" is not a param")
				} else if v != nil {
					if *v != math.Trunc(*v) || math.Abs(*v) > 1<<53 {
						d.bad(join(join(at, "params"), k), "must be an integer")
					} else {
						a[k] = strconv.Itoa(int(*v))
					}
				}
			}
		}
		ns = append(ns, graph.Node{ID: id, Kind: kind, Attrs: a})
	}
	var es []graph.Edge
	for i, l := range links {
		if l == nil {
			continue
		}
		at := "links[" + strconv.Itoa(i) + "]"
		e := graph.Edge{Kind: d.text(l, "kind", at), A: d.text(l, "a", at), B: d.text(l, "b", at), Attrs: map[string]string{tick.AttrOrd: strconv.Itoa(i)}}
		if id := d.str(l, "id", at); id != nil && *id != tick.LinkID(e) {
			d.bad(join(at, "id"), "a link id is derived: "+tick.LinkID(e))
		} else if _, ok := get(l, "id"); !ok {
			d.bad(join(at, "id"), "a link id is derived: "+tick.LinkID(e))
		}
		if when, _ := d.strs(l, "when", at); len(when) > 0 {
			if slices.ContainsFunc(when, func(s string) bool { return strings.Contains(s, ",") }) {
				d.bad(at, "a when term holds no comma")
			}
			e.Attrs[tick.AttrWhen] = strings.Join(when, ",")
		}
		if v := d.str(l, "from", at); v != nil {
			e.Attrs[tick.AttrFrom] = *v
		}
		if v := d.str(l, "authority", at); v != nil {
			e.Attrs[tick.AttrAuthority] = *v
		}
		for k, f := range map[string]string{"bump": tick.AttrBump, "not": tick.AttrNot} {
			if v := d.flag(l, k, at); v != nil {
				if *v {
					e.Attrs[f] = "true"
				} else {
					d.bad(at, k+" is true")
				}
			}
		}
		es = append(es, e)
	}
	for i, it := range items {
		if it == nil {
			continue
		}
		at := "items[" + strconv.Itoa(i) + "]"
		x := tick.Item{Subject: d.text(it, "subject", at), Version: num(it, "version", at), At: d.text(it, "at", at),
			Since: num(it, "since", at), From: d.text(it, "from", at),
			Arrive: opt(it, "arrive", at), WaitUntil: opt(it, "waitUntil", at)}
		if p := d.str(it, "ending", at); p != nil {
			x.Ending = *p
			if *p == "" {
				d.bad(at, "ending is win or fail")
			}
		}
		m.Items = append(m.Items, x)
	}
	for i, c := range claims {
		if c == nil {
			continue
		}
		at := "claims[" + strconv.Itoa(i) + "]"
		key := d.str(c, "key", at)
		if key == nil {
			d.bad(at, "key is required")
			continue
		}
		m.Claims = append(m.Claims, tick.Claim{Node: d.text(c, "node", at), Key: *key, Since: num(c, "since", at)})
	}
	if len(mem) > 0 {
		m.Mem = map[string]int{}
		for k := range mem {
			m.Mem[k] = num(mem, k, "mem")
		}
	}
	if len(d.fs) > 0 {
		return nil, nil, tick.Marking{}, tick.JoinFaults(d.fs)
	}
	return ns, es, m, nil
}
