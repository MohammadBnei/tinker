package tick

import (
	"errors"
	"slices"
	"strconv"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// The edit API: each call copies the nodes and edges, changes one entry and goes back through Load, so there is no
// second validation path. An edit that would leave the world or its marking invalid is refused with Load's faults;
// nothing is pruned. Reset first when a live marking is in the way. Edits get no Allow hook: the host checks first.

// nextOrd is one past the largest ord in use (0 for none).
func nextOrd(ords []map[string]string) int {
	next := 0
	for _, a := range ords {
		if n, ok := intAttr(a[AttrOrd]); ok && n >= next {
			next = n + 1
		}
	}
	return next
}

func withOrd(attrs map[string]string, ord int) map[string]string {
	a := make(map[string]string, len(attrs)+1)
	for k, v := range attrs {
		a[k] = v
	}
	a[AttrOrd] = strconv.Itoa(ord)
	return a
}

// Place adds a node, or replaces the node with the same id (a move, a relabel, a retune). A new node takes the next
// ord; a replaced one keeps its own, whatever n carries.
func Place(g *graph.Graph, m Marking, n graph.Node) (*graph.Graph, Marking, error) {
	nodes := slices.Clone(g.Nodes())
	at := slices.IndexFunc(nodes, func(x graph.Node) bool { return x.ID == n.ID })
	if at >= 0 {
		n.Attrs = withOrd(n.Attrs, ordOf(nodes[at].Attrs))
		nodes[at] = n
	} else {
		ords := make([]map[string]string, len(nodes))
		for i, x := range nodes {
			ords[i] = x.Attrs
		}
		n.Attrs = withOrd(n.Attrs, nextOrd(ords))
		nodes = append(nodes, n)
	}
	return Load(nodes, g.Edges(), m)
}

// Link adds an edge, or replaces the edge of the same kind, a and b. Ord as Place.
func Link(g *graph.Graph, m Marking, e graph.Edge) (*graph.Graph, Marking, error) {
	edges := slices.Clone(g.Edges())
	key := g.Schema().Key(e.Kind, e.A, e.B)
	at := slices.IndexFunc(edges, func(x graph.Edge) bool { return g.Schema().Key(x.Kind, x.A, x.B) == key })
	if at >= 0 {
		e.Attrs = withOrd(e.Attrs, ordOf(edges[at].Attrs))
		edges[at] = e
	} else {
		ords := make([]map[string]string, len(edges))
		for i, x := range edges {
			ords[i] = x.Attrs
		}
		e.Attrs = withOrd(e.Attrs, nextOrd(ords))
		edges = append(edges, e)
	}
	return Load(g.Nodes(), edges, m)
}

// Remove drops a node (with its own links) or a link, by its id: a node id, or a link id a>b, a~b, a!b (a node id
// cannot hold those). It is refused, by Load, while another link still names the node in from, authority or a when
// term, or while an item or claim depends on what goes.
func Remove(g *graph.Graph, m Marking, id string) (*graph.Graph, Marking, error) {
	if _, ok := g.Node(id); ok {
		nodes := slices.DeleteFunc(slices.Clone(g.Nodes()), func(x graph.Node) bool { return x.ID == id })
		edges := slices.DeleteFunc(slices.Clone(g.Edges()), func(x graph.Edge) bool { return x.A == id || x.B == id })
		return Load(nodes, edges, m)
	}
	edges := slices.DeleteFunc(slices.Clone(g.Edges()), func(x graph.Edge) bool { return LinkID(x) == id })
	if len(edges) == len(g.Edges()) {
		return nil, Marking{}, errors.New("remove: no node or link " + id)
	}
	return Load(g.Nodes(), edges, m)
}

// Reset is the world's starting marking: tick 0, seq 0, the baseline claims and the seed items (the world's tick-0
// items, which the host keeps from Load: cluster starts with its five pods). TickSeconds is kept. The result goes
// through Load like every edit, so a seed item at a node an edit has since removed is refused.
func Reset(g *graph.Graph, m Marking, seed []Item) (Marking, error) {
	_, r, err := Load(g.Nodes(), g.Edges(), Marking{
		TickSeconds: m.TickSeconds,
		Items:       slices.Clone(seed),
		Claims:      Index(g).Baseline(),
		Mem:         map[string]int{},
	})
	return r, err
}
