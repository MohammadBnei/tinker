package tick

import (
	"errors"
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// Load is the one door: graph.New, then Check, then the marking's rules (world.ts parseWorld's role). A graph.New
// fault returns alone, since Check needs a built graph; after that every fault is reported, joined.
func Load(nodes []graph.Node, edges []graph.Edge, m Marking) (*graph.Graph, Marking, error) {
	g, err := graph.New(Schema, nodes, edges)
	if err != nil {
		return nil, Marking{}, err
	}
	if err := errors.Join(Check(g), checkMarking(g, m)); err != nil {
		return nil, Marking{}, err
	}
	return g, m, nil
}

func isKind(g *graph.Graph, id, kind string) bool {
	n, ok := g.Node(id)
	return ok && n.Kind == kind
}

// checkMarking holds the marking to the graph: ranges, items (at a place or in a flow), claims, fell and mem.
// An explicit Arrive or WaitUntil is never 0 in v5, so 0 is absent.
func checkMarking(g *graph.Graph, m Marking) error {
	var fs []*graph.Fault
	f := func(code, at, say string) { fs = append(fs, &graph.Fault{Code: code, At: at, Say: say}) }
	if m.Tick < 0 {
		f(CodeMarking, "tick", "tick must be >= 0")
	}
	if m.Seq < 0 {
		f(CodeMarking, "seq", "seq must be >= 0")
	}
	if m.TickSeconds < 1 {
		f(CodeMarking, "tickSeconds", "tickSeconds must be >= 1")
	}
	flows := map[string]bool{}
	for _, e := range g.Edges() {
		if e.Kind == EdgeFlow {
			flows[LinkID(e)] = true
		}
	}
	scope := Index(g).ScopeOf()
	subjects := map[string]bool{}
	live := map[string]bool{}
	for i, it := range m.Items {
		at := "items[" + strconv.Itoa(i) + "]"
		from, fromOK := g.Node(it.From)
		if !SubjectOK(it.Subject) || subjects[it.Subject] || it.Version < 1 || it.Since < 0 || it.Since > m.Tick ||
			!fromOK || from.Kind != KindSource || it.At == "" {
			f(CodeItem, at, "needs a unique subject without @ or spaces, version >= 1, since 0..tick, from a source and at")
			continue
		}
		subjects[it.Subject] = true
		place, parked := g.Node(it.At)
		parked = parked && holds(place.Kind)
		if !parked && !flows[it.At] {
			f(CodeItem, at, "at names a node that holds items, or a flow")
		}
		if flows[it.At] && it.Arrive != it.Since+1 || !flows[it.At] && it.Arrive != 0 {
			f(CodeItem, at, "arrive is since + 1, exactly when at is a flow")
		}
		if it.WaitUntil != 0 {
			d, err := strconv.Atoi(place.Attrs[AttrDelay])
			if !parked || err != nil || (place.Kind != KindThing && place.Kind != KindSource) || it.WaitUntil < 1 || it.WaitUntil > it.Since+d {
				f(CodeItem, at, "waitUntil is at most since + delay, at a Thing with a delay")
			}
		}
		if it.Ending != "" && (!parked || it.Ending != "win" && it.Ending != "fail") {
			f(CodeItem, at, "ending is win or fail, on an item at a node")
		}
		if it.Ending == "" {
			live[it.Subject+"@"+strconv.Itoa(it.Version)] = true
		}
	}
	seen := map[string]bool{}
	for i, c := range m.Claims {
		at := "claims[" + strconv.Itoa(i) + "]"
		n, ok := g.Node(c.Node)
		if !ok || holds(n.Kind) {
			f(CodeClaim, at, "node must be a When or a state Thing")
			continue
		}
		if inItem := scope[c.Node] == ScopeItem; inItem && !live[c.Key] || !inItem && c.Key != "" {
			f(CodeClaim, at, "key must be '' for a world node, else a live item's key")
			continue
		}
		if c.Since < 0 || c.Since > m.Tick {
			f(CodeClaim, at, "since must be 0..tick")
		}
		if k := c.Node + "|" + c.Key; seen[k] {
			f(CodeClaim, at, k+" appears twice")
		} else {
			seen[k] = true
		}
	}
	for i, s := range m.Fell {
		j := strings.IndexByte(s, '|')
		if n, ok := g.Node(s[:max(j, 0)]); j < 0 || !ok || holds(n.Kind) {
			f(CodeFell, "fell["+strconv.Itoa(i)+"]", "must be node|key of a When or a state Thing")
		}
	}
	for k, v := range m.Mem {
		if v < 1 {
			f(CodeMem, k, "must be an integer >= 1")
		}
		if off, ok := strings.CutPrefix(k, "off/"); ok {
			if _, isNode := g.Node(off); !isNode {
				f(CodeMem, k, "off/ must name a node")
			}
		} else if id, _, _ := strings.Cut(k, "|"); !isKind(g, id, KindCount) {
			f(CodeMem, k, "must be off/node or a count node|subject")
		}
	}
	return JoinFaults(fs)
}
