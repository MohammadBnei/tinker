package corpus

import (
	"strconv"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

var (
	elementNames = []string{"Thing", "Store", "When"}
	memberNames  = []string{"Thing", "Store", "When", "Block"}
)

// Schema is the corpus as a graph vocabulary: five node kinds and six edge kinds. It states what a schema can (the sign
// names, a wish into a Thing, one parent per kind, acyclic Blocks, the attrs each kind carries). Validate states the rest
// and keeps validate.ts's codes; Graph is a second opinion, stricter in two places (see Validate).
var Schema = graph.Schema{
	Name: "corpus",
	Nodes: []graph.NodeKind{
		{Name: "Thing", Attrs: elementAttrs},
		{Name: "Store", Attrs: elementAttrs},
		{Name: "When", Attrs: elementAttrs},
		{Name: "Zone", Attrs: []string{"ord", "say", "label"}},
		{Name: "Block", Attrs: []string{"ord", "say", "label", "ports", "loop", "period", "duration", "status"}},
	},
	Edges: []graph.EdgeKind{
		{Name: "cause", A: elementNames, B: elementNames, Attrs: linkAttrs},
		{Name: "flow", A: elementNames, B: elementNames, Attrs: linkAttrs},
		{Name: "wish", A: elementNames, B: []string{"Thing"}, Attrs: linkAttrs},
		{Name: "related", A: elementNames, B: elementNames, Symmetric: true, Attrs: linkAttrs},
		{Name: "in-zone", A: []string{"Zone"}, B: memberNames, MaxIn: 1},
		{Name: "in-block", A: []string{"Block"}, B: memberNames, MaxIn: 1, Acyclic: true},
	},
}

var (
	elementAttrs = []string{"ord", "say", "label", "rule", "aspects", "status", "evidence", "key", "groupBy", "duration", "period", "reason"}
	linkAttrs    = []string{"ord", "id", "say", "clears", "capacity", "status"}
)

// Graph builds the corpus as a graph over Schema. Lists are comma-joined; ord is the claim's place in the corpus.
func Graph(c Corpus) (*graph.Graph, error) {
	var nodes []graph.Node
	var edges []graph.Edge
	for i, cl := range c.Claims {
		ord := strconv.Itoa(i)
		attrs := map[string]string{"ord": ord, "say": cl.Say}
		set := func(k, v string) {
			if v != "" {
				attrs[k] = v
			}
		}
		set("label", cl.Label)
		set("status", cl.Status)
		if cl.Has("link") {
			set("id", cl.ID)
			if cl.Clears {
				attrs["clears"] = "true"
			}
			if cl.Capacity > 0 {
				attrs["capacity"] = strconv.Itoa(cl.Capacity)
			}
			edges = append(edges, graph.Edge{Kind: cl.Link, A: cl.From, B: cl.To, Attrs: attrs})
			continue
		}
		set("rule", cl.Rule)
		set("evidence", cl.Evidence)
		set("key", cl.Key)
		set("duration", cl.Duration)
		set("period", cl.Period)
		set("reason", cl.Reason)
		set("aspects", strings.Join(cl.Aspects, ","))
		set("groupBy", strings.Join(cl.GroupBy, ","))
		set("ports", strings.Join(cl.Ports, ","))
		if cl.Loop {
			attrs["loop"] = "true"
		}
		kind, member := cl.Form, ""
		if cl.Has("container") {
			kind, member = cl.Container, "in-"+strings.ToLower(cl.Container)
		}
		nodes = append(nodes, graph.Node{ID: cl.ID, Kind: kind, Attrs: attrs})
		for _, m := range cl.Members {
			edges = append(edges, graph.Edge{Kind: member, A: cl.ID, B: m})
		}
	}
	return graph.New(Schema, nodes, edges)
}
