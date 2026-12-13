// Package graph is Tinker's core: a typed, attributed graph whose Schema is data. The tick and every host's own
// vocabulary (a lexical one, say) are Schema values over it; there is no interpretation type. Names follow the
// README glossary. No floats, no map iteration on any output path, no syscall/js (TinyGo and native hosts alike).
//
// Fault order: Schema.Check sorts its faults by At, then Say (all carry CodeSchema); New reports a faulty schema's
// faults alone, else its graph faults sorted by Code, then At, then Say.
package graph

import (
	"sort"
	"strings"
)

// Trust values: the certainty axis, drawn as a mark and never as a hue.
const (
	Checked   = "checked"
	Unchecked = "unchecked"
)

// Node is one element of a graph. Attrs are free key-value pairs; the core reads none of them (x and z included).
type Node struct {
	ID    string            `json:"id"`
	Kind  string            `json:"kind"`
	Attrs map[string]string `json:"attrs,omitempty"`
}

// Evidence says why an edge exists: its kind (one the Schema declares), a reference, and a plain line.
type Evidence struct {
	Kind string `json:"kind"`
	Ref  string `json:"ref,omitempty"`
	Say  string `json:"say,omitempty"`
}

// Edge joins A to B. It has no id: its identity is Schema.Key(Kind, A, B), and a symmetric kind's ends are stored
// ordered (A < B). Trust is empty when its kind declares no trust values.
type Edge struct {
	Kind     string            `json:"kind"`
	A        string            `json:"a"`
	B        string            `json:"b"`
	Trust    string            `json:"trust,omitempty"`
	Attrs    map[string]string `json:"attrs,omitempty"`
	Evidence []Evidence        `json:"evidence,omitempty"`
}

// NodeKind declares a node kind. A junction costs 0 hops on a Walk. Attrs lists the attribute names it may carry
// (empty: any).
type NodeKind struct {
	Name     string   `json:"name"`
	Junction bool     `json:"junction,omitempty"`
	Attrs    []string `json:"attrs,omitempty"`
}

// EdgeKind declares an edge kind: the node kinds its ends may have (A, B), whether it is symmetric or acyclic, the
// most edges of this kind one node may receive (MaxIn, 0: no limit), its allowed trust values (empty: the edge
// carries none) and its attribute names (empty: any).
type EdgeKind struct {
	Name      string   `json:"name"`
	A         []string `json:"a"`
	B         []string `json:"b"`
	Symmetric bool     `json:"symmetric,omitempty"`
	Acyclic   bool     `json:"acyclic,omitempty"`
	MaxIn     int      `json:"maxIn,omitempty"`
	Trust     []string `json:"trust,omitempty"`
	Attrs     []string `json:"attrs,omitempty"`
}

// Schema is a vocabulary as data: its node kinds, its edge kinds and its evidence kinds.
type Schema struct {
	Name     string     `json:"name"`
	Nodes    []NodeKind `json:"nodes"`
	Edges    []EdgeKind `json:"edges"`
	Evidence []string   `json:"evidence,omitempty"`
}

// NodeKind returns the declared node kind named name.
func (s Schema) NodeKind(name string) (NodeKind, bool) {
	for _, k := range s.Nodes {
		if k.Name == name {
			return k, true
		}
	}
	return NodeKind{}, false
}

// EdgeKind returns the declared edge kind named name.
func (s Schema) EdgeKind(name string) (EdgeKind, bool) {
	for _, k := range s.Edges {
		if k.Name == name {
			return k, true
		}
	}
	return EdgeKind{}, false
}

// Key is an edge's identity: its kind and its ends, the ends ordered when the kind is symmetric.
func (s Schema) Key(kind, a, b string) string {
	if k, ok := s.EdgeKind(kind); ok && k.Symmetric && b < a {
		a, b = b, a
	}
	return esc(kind) + "|" + esc(a) + "|" + esc(b)
}

// keyEsc makes Key injective: "\\" and "|" are escaped, so a bare "|" only ever separates.
var keyEsc = strings.NewReplacer(`\`, `\\`, `|`, `\|`)

func esc(s string) string { return keyEsc.Replace(s) }

// Fault codes: exported, stable, and the only codes graph.New and Schema.Check report.
const (
	CodeUnknownKind = "unknown-kind" // a node or edge names a kind the schema does not declare
	CodeEmptyID     = "empty-id"     // a node has an empty id (Walk's Via uses "" for the focus)
	CodeDupNode     = "dup-node"     // two nodes share an id
	CodeDupEdge     = "dup-edge"     // two edges share a key (a host dedupes before New)
	CodeUnknownRef  = "unknown-ref"  // an edge end names no node
	CodeSelfLink    = "self-link"    // an edge joins a node to itself
	CodeDomain      = "domain"       // an edge end's node kind is not one its edge kind allows
	CodeMaxIn       = "max-in"       // a node receives more edges of a kind than MaxIn
	CodeCycle       = "cycle"        // an acyclic kind closes a loop
	CodeTrust       = "trust"        // a trust value the edge kind does not allow (or one where it allows none)
	CodeAttr        = "attr"         // an attribute name its kind does not declare
	CodeEvidence    = "evidence"     // an evidence kind the schema does not declare
	CodeSchema      = "schema"       // the schema itself is wrong (Schema.Check)
)

// Fault is one thing wrong with a schema or a graph: its code, where (a node id, an edge key or a kind name), and a
// plain line. New and Check return every fault, joined with errors.Join, in a fixed order.
type Fault struct {
	Code string `json:"code"`
	At   string `json:"at"`
	Say  string `json:"say"`
}

func (f *Fault) Error() string { return f.Code + " at " + f.At + ": " + f.Say }

// Graph is a validated graph: built only by New. Its nodes are sorted by id, its edges by key; inc lists, for each
// node id, the indices (ascending) of the edges touching it at either end.
type Graph struct {
	schema Schema
	nodes  []Node
	byID   map[string]int
	edges  []Edge
	inc    map[string][]int
}

// Schema returns the graph's schema. Its slices are the graph's own: do not change them.
func (g *Graph) Schema() Schema { return g.schema }

// Nodes returns the nodes, sorted by id. The slice is the graph's own: do not change it.
func (g *Graph) Nodes() []Node { return g.nodes }

// Edges returns the edges, sorted by key. The slice is the graph's own: do not change it.
func (g *Graph) Edges() []Edge { return g.edges }

// Node returns the node with this id. Its Attrs map is the graph's own: do not change it.
func (g *Graph) Node(id string) (Node, bool) {
	i, ok := g.byID[id]
	if !ok {
		return Node{}, false
	}
	return g.nodes[i], true
}

// Incident returns the edges touching id at either end, in key order.
func (g *Graph) Incident(id string) []Edge {
	ix := g.inc[id]
	out := make([]Edge, len(ix))
	for i, e := range ix {
		out[i] = g.edges[e]
	}
	return out
}

// Reach is one node a Walk reached: its hop count from the focus and the node it came from (empty for the focus).
type Reach struct {
	ID   string `json:"id"`
	Hops int    `json:"hops"`
	Via  string `json:"via,omitempty"`
}

// sortedKeys returns a map's keys in order: the only way an output path may read a map.
func sortedKeys[V any](m map[string]V) []string {
	ks := make([]string, 0, len(m))
	for k := range m {
		ks = append(ks, k)
	}
	sort.Strings(ks)
	return ks
}
