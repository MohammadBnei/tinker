package graph

import (
	"errors"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

// New builds a Graph. It copies its inputs, orders a symmetric kind's ends (A < B), sorts nodes by id and edges by
// key, and reports every fault (joined, sorted by code, place and line). On any fault the graph is nil. A host
// dedupes edges first: New refuses duplicates. Loops of an acyclic kind that share nodes are reported as one cycle
// fault (per strongly connected component).
func New(s Schema, nodes []Node, edges []Edge) (*Graph, error) {
	// A faulty schema says nothing reliable about a graph: report the schema's faults alone.
	if err := s.Check(); err != nil {
		return nil, err
	}
	s = cloneSchema(s)
	var fs []*Fault
	fault := func(code, at, say string) { fs = append(fs, &Fault{Code: code, At: at, Say: say}) }

	evid := map[string]bool{}
	for _, e := range s.Evidence {
		evid[e] = true
	}

	// nodes
	ns := make([]Node, 0, len(nodes))
	kindOf := map[string]string{}
	for _, n := range nodes {
		if n.ID == "" {
			fault(CodeEmptyID, "", "a node has an empty id")
			continue
		}
		n.Attrs = cloneMap(n.Attrs)
		nk, ok := s.NodeKind(n.Kind)
		if !ok {
			fault(CodeUnknownKind, n.ID, "node kind "+strconv.Quote(n.Kind)+" is not declared")
		} else {
			checkAttrs(n.Attrs, nk.Attrs, n.ID, "node kind "+nk.Name, fault)
		}
		if _, dup := kindOf[n.ID]; dup {
			fault(CodeDupNode, n.ID, "node id used twice")
			continue
		}
		kindOf[n.ID] = n.Kind
		ns = append(ns, n)
	}
	sort.Slice(ns, func(i, j int) bool { return ns[i].ID < ns[j].ID })
	byID := make(map[string]int, len(ns))
	for i, n := range ns {
		byID[n.ID] = i
	}

	// edges
	es := make([]Edge, 0, len(edges))
	keys := map[string]string{} // edge index in es -> key, by position
	seen := map[string]bool{}
	var good []int // indices into es of edges whose ends and kind are sound
	for _, e := range edges {
		e.Attrs = cloneMap(e.Attrs)
		e.Evidence = append([]Evidence(nil), e.Evidence...)
		if len(e.Evidence) == 0 {
			e.Evidence = nil
		}
		ek, kok := s.EdgeKind(e.Kind)
		if kok && ek.Symmetric && e.B < e.A {
			e.A, e.B = e.B, e.A
		}
		key := s.Key(e.Kind, e.A, e.B)
		if seen[key] {
			fault(CodeDupEdge, key, "edge appears twice")
			continue
		}
		seen[key] = true
		ok := kok
		if !kok {
			fault(CodeUnknownKind, key, "edge kind "+strconv.Quote(e.Kind)+" is not declared")
		}
		for i, end := range [2]string{e.A, e.B} {
			if _, has := kindOf[end]; !has {
				if i == 0 || e.A != e.B { // a self-link to a missing node names it once
					fault(CodeUnknownRef, key, "no node "+strconv.Quote(end))
				}
				ok = false
			}
		}
		if e.A == e.B {
			fault(CodeSelfLink, key, "edge joins "+strconv.Quote(e.A)+" to itself")
			ok = false
		}
		if kok {
			_, aDecl := s.NodeKind(kindOf[e.A])
			_, bDecl := s.NodeKind(kindOf[e.B])
			if ok && aDecl && bDecl && !domainOK(ek, kindOf[e.A], kindOf[e.B]) {
				fault(CodeDomain, key, "node kinds "+kindOf[e.A]+" and "+kindOf[e.B]+" do not fit "+ek.Name)
				ok = false
			}
			checkTrust(e.Trust, ek, key, fault)
			checkAttrs(e.Attrs, ek.Attrs, key, "edge kind "+ek.Name, fault)
		}
		for _, ev := range e.Evidence {
			if !evid[ev.Kind] {
				fault(CodeEvidence, key, "evidence kind "+strconv.Quote(ev.Kind)+" is not declared")
			}
		}
		if ok {
			good = append(good, len(es))
		}
		keys[strconv.Itoa(len(es))] = key
		es = append(es, e)
	}

	// MaxIn and cycles, over the sound edges
	type kn struct{ kind, node string }
	in := map[kn]int{}
	dir := map[string]map[string][]string{} // acyclic kind -> from -> to
	for _, i := range good {
		e := es[i]
		ek, _ := s.EdgeKind(e.Kind)
		in[kn{e.Kind, e.B}]++
		if ek.Symmetric {
			in[kn{e.Kind, e.A}]++
		}
		if ek.Acyclic {
			if dir[e.Kind] == nil {
				dir[e.Kind] = map[string][]string{}
			}
			dir[e.Kind][e.A] = append(dir[e.Kind][e.A], e.B)
		}
	}
	for _, ek := range s.Edges {
		if ek.MaxIn > 0 {
			for _, n := range ns {
				if c := in[kn{ek.Name, n.ID}]; c > ek.MaxIn {
					fault(CodeMaxIn, n.ID, strconv.Itoa(c)+" "+ek.Name+" edges arrive, at most "+strconv.Itoa(ek.MaxIn))
				}
			}
		}
	}
	for _, ek := range s.Edges {
		adj := dir[ek.Name]
		for _, comp := range loops(adj) {
			fault(CodeCycle, comp[0], ek.Name+" closes a loop through "+strings.Join(comp, ", "))
		}
	}

	if len(fs) > 0 {
		sort.Slice(fs, func(i, j int) bool {
			a, b := fs[i], fs[j]
			if a.Code != b.Code {
				return a.Code < b.Code
			}
			if a.At != b.At {
				return a.At < b.At
			}
			return a.Say < b.Say
		})
		errs := make([]error, len(fs))
		for i, f := range fs {
			errs[i] = f
		}
		return nil, errors.Join(errs...)
	}

	// sort edges by key
	type ke struct {
		k string
		e Edge
	}
	kes := make([]ke, len(es))
	for i, e := range es {
		kes[i] = ke{keys[strconv.Itoa(i)], e}
	}
	sort.Slice(kes, func(i, j int) bool { return kes[i].k < kes[j].k })
	inc := map[string][]int{}
	for i, x := range kes {
		es[i] = x.e
		inc[x.e.A] = append(inc[x.e.A], i)
		inc[x.e.B] = append(inc[x.e.B], i)
	}
	return &Graph{schema: s, nodes: ns, byID: byID, edges: es, inc: inc}, nil
}

func domainOK(k EdgeKind, a, b string) bool {
	in := func(l []string, v string) bool {
		for _, x := range l {
			if x == v {
				return true
			}
		}
		return false
	}
	if in(k.A, a) && in(k.B, b) {
		return true
	}
	return k.Symmetric && in(k.A, b) && in(k.B, a)
}

func checkTrust(v string, k EdgeKind, at string, fault func(code, at, say string)) {
	switch {
	case len(k.Trust) == 0 && v != "":
		fault(CodeTrust, at, k.Name+" carries no trust, got "+strconv.Quote(v))
	case len(k.Trust) > 0:
		for _, t := range k.Trust {
			if t == v {
				return
			}
		}
		fault(CodeTrust, at, "trust "+strconv.Quote(v)+" is not allowed on "+k.Name)
	}
}

func checkAttrs(m map[string]string, allowed []string, at, of string, fault func(code, at, say string)) {
	if len(allowed) == 0 {
		return
	}
	for _, name := range sortedKeys(m) {
		found := false
		for _, a := range allowed {
			if a == name {
				found = true
				break
			}
		}
		if !found {
			fault(CodeAttr, at, "attr "+strconv.Quote(name)+" is not listed by "+of)
		}
	}
}

// loops returns the strongly connected components of adj that hold a loop, each sorted by id, so comp[0] is the
// smallest id on it (Tarjan; self-links never get here). Output order follows sorted node ids.
func loops(adj map[string][]string) [][]string {
	ids := sortedKeys(adj)
	idx, low := map[string]int{}, map[string]int{}
	on := map[string]bool{}
	var stack []string
	var out [][]string
	n := 0
	var visit func(v string)
	visit = func(v string) {
		n++
		idx[v], low[v] = n, n
		stack = append(stack, v)
		on[v] = true
		for _, w := range adj[v] {
			if idx[w] == 0 {
				visit(w)
				low[v] = min(low[v], low[w])
			} else if on[w] {
				low[v] = min(low[v], idx[w])
			}
		}
		if low[v] == idx[v] {
			var comp []string
			for {
				w := stack[len(stack)-1]
				stack = stack[:len(stack)-1]
				on[w] = false
				comp = append(comp, w)
				if w == v {
					break
				}
			}
			if len(comp) > 1 {
				sort.Strings(comp)
				out = append(out, comp)
			}
		}
	}
	for _, v := range ids {
		if idx[v] == 0 {
			visit(v)
		}
	}
	return out
}

func cloneMap(m map[string]string) map[string]string {
	if len(m) == 0 {
		return nil
	}
	c := make(map[string]string, len(m))
	for k, v := range m {
		c[k] = v
	}
	return c
}

func cloneSchema(s Schema) Schema {
	c := Schema{Name: s.Name, Evidence: append([]string(nil), s.Evidence...)}
	for _, n := range s.Nodes {
		n.Attrs = append([]string(nil), n.Attrs...)
		c.Nodes = append(c.Nodes, n)
	}
	for _, e := range s.Edges {
		e.A = append([]string(nil), e.A...)
		e.B = append([]string(nil), e.B...)
		e.Trust = append([]string(nil), e.Trust...)
		e.Attrs = append([]string(nil), e.Attrs...)
		c.Edges = append(c.Edges, e)
	}
	return c
}

// MarshalJSON writes the graph as canonical bytes: {"schema":...,"nodes":[...],"edges":[...]}. It is hand-written
// (no reflection) so TinyGo can build it; map keys come out sorted and empty fields are left out, except an
// edge kind's a and b lists, which are written as [] when empty (never null).
func (g *Graph) MarshalJSON() ([]byte, error) {
	var b []byte
	b = append(b, '{')
	b = append(b, "\"schema\":"...)
	b = appendSchema(b, g.schema)
	b = append(b, ",\"nodes\":["...)
	for i, n := range g.nodes {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(b, "{\"id\":"...)
		b = AppendString(b, n.ID)
		b = append(b, ",\"kind\":"...)
		b = AppendString(b, n.Kind)
		b = appendMap(b, "attrs", n.Attrs)
		b = append(b, '}')
	}
	b = append(b, "],\"edges\":["...)
	for i, e := range g.edges {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(b, "{\"kind\":"...)
		b = AppendString(b, e.Kind)
		b = append(b, ",\"a\":"...)
		b = AppendString(b, e.A)
		b = append(b, ",\"b\":"...)
		b = AppendString(b, e.B)
		if e.Trust != "" {
			b = append(b, ",\"trust\":"...)
			b = AppendString(b, e.Trust)
		}
		b = appendMap(b, "attrs", e.Attrs)
		if len(e.Evidence) > 0 {
			b = append(b, ",\"evidence\":["...)
			for j, ev := range e.Evidence {
				if j > 0 {
					b = append(b, ',')
				}
				b = append(b, "{\"kind\":"...)
				b = AppendString(b, ev.Kind)
				if ev.Ref != "" {
					b = append(b, ",\"ref\":"...)
					b = AppendString(b, ev.Ref)
				}
				if ev.Say != "" {
					b = append(b, ",\"say\":"...)
					b = AppendString(b, ev.Say)
				}
				b = append(b, '}')
			}
			b = append(b, ']')
		}
		b = append(b, '}')
	}
	b = append(b, "]}"...)
	return b, nil
}

func appendSchema(b []byte, s Schema) []byte {
	b = append(b, "{\"name\":"...)
	b = AppendString(b, s.Name)
	b = append(b, ",\"nodes\":["...)
	for i, n := range s.Nodes {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(b, "{\"name\":"...)
		b = AppendString(b, n.Name)
		if n.Junction {
			b = append(b, ",\"junction\":true"...)
		}
		b = appendList(b, "attrs", n.Attrs, true)
		b = append(b, '}')
	}
	b = append(b, "],\"edges\":["...)
	for i, e := range s.Edges {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(b, "{\"name\":"...)
		b = AppendString(b, e.Name)
		b = appendList(b, "a", e.A, false)
		b = appendList(b, "b", e.B, false)
		if e.Symmetric {
			b = append(b, ",\"symmetric\":true"...)
		}
		if e.Acyclic {
			b = append(b, ",\"acyclic\":true"...)
		}
		if e.MaxIn != 0 {
			b = append(b, ",\"maxIn\":"...)
			b = strconv.AppendInt(b, int64(e.MaxIn), 10)
		}
		b = appendList(b, "trust", e.Trust, true)
		b = appendList(b, "attrs", e.Attrs, true)
		b = append(b, '}')
	}
	b = append(b, ']')
	b = appendList(b, "evidence", s.Evidence, true)
	return append(b, '}')
}

// appendList writes ,"name":[...]; an empty list is left out when omit is set, else written as [].
func appendList(b []byte, name string, l []string, omit bool) []byte {
	if len(l) == 0 && omit {
		return b
	}
	b = append(b, ",\""...)
	b = append(b, name...)
	b = append(b, "\":["...)
	for i, v := range l {
		if i > 0 {
			b = append(b, ',')
		}
		b = AppendString(b, v)
	}
	return append(b, ']')
}

// appendMap writes ,"name":{...} with keys in order; an empty map is left out.
func appendMap(b []byte, name string, m map[string]string) []byte {
	if len(m) == 0 {
		return b
	}
	b = append(b, ",\""...)
	b = append(b, name...)
	b = append(b, "\":{"...)
	for i, k := range sortedKeys(m) {
		if i > 0 {
			b = append(b, ',')
		}
		b = AppendString(b, k)
		b = append(b, ':')
		b = AppendString(b, m[k])
	}
	return append(b, '}')
}

const hexDigits = "0123456789abcdef"

// AppendString writes s as JSON.stringify does for well-formed UTF-8: quotes, backslashes and control bytes escaped (\b and \f as short escapes), invalid UTF-8 bytes written as
// the escape for U+FFFD, the rest as is.
func AppendString(b []byte, s string) []byte {
	b = append(b, '"')
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c == '"' || c == '\\':
			b = append(b, '\\', c)
		case c == '\n':
			b = append(b, '\\', 'n')
		case c == '\r':
			b = append(b, '\\', 'r')
		case c == '\t':
			b = append(b, '\\', 't')
		case c == '\b':
			b = append(b, '\\', 'b')
		case c == '\f':
			b = append(b, '\\', 'f')
		case c < 0x20:
			b = append(b, '\\', 'u', '0', '0', hexDigits[c>>4], hexDigits[c&15])
		case c >= utf8.RuneSelf:
			r, size := utf8.DecodeRuneInString(s[i:])
			if r == utf8.RuneError && size == 1 {
				b = append(b, "\\ufffd"...)
			} else {
				b = append(b, s[i:i+size]...)
			}
			i += size - 1
		default:
			b = append(b, c)
		}
	}
	return append(b, '"')
}
