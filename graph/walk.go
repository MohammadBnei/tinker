package graph

import "sort"

// Walk is a 0-1 breadth-first search starting at from over g's edges, followed in both directions. follow nil takes every
// edge, else only the edges it accepts. Entering a junction node costs 0 hops, any other node 1. It returns the
// nodes with Hops <= maxHops, sorted by (Hops, ID), the focus first; each node's Via is the smallest-id node it can be
// reached from on a shortest path; among adjacent junctions at one hop count, Via is the node each was first
// reached from, so Path never loops. An unknown from, or maxHops < 0, returns nil.
func Walk(g *Graph, from string, maxHops int, follow func(Edge) bool) []Reach {
	if _, ok := g.Node(from); !ok || maxHops < 0 {
		return nil
	}
	near := func(id string) []string {
		var out []string
		for _, e := range g.Incident(id) {
			if follow != nil && !follow(e) {
				continue
			}
			if e.A == id {
				out = append(out, e.B)
			} else {
				out = append(out, e.A)
			}
		}
		return out
	}
	junction := func(id string) bool {
		n, _ := g.Node(id)
		k, ok := g.schema.NodeKind(n.Kind)
		return ok && k.Junction
	}
	out := []Reach{{ID: from}}
	done := map[string]bool{from: true}
	prev := []string{from} // the nodes settled at the level before
	for h := 0; h <= maxHops && len(prev) > 0; h++ {
		var level []Reach
		cand := map[string]string{} // unsettled node -> smallest settled neighbour
		offer := func(u string) {
			for _, v := range near(u) {
				if done[v] {
					continue
				}
				if w, ok := cand[v]; !ok || u < w {
					cand[v] = u
				}
			}
		}
		if h == 0 {
			level = []Reach{out[0]}
			offer(from)
			cand = pickJunctions(cand, junction)
		} else {
			// Entering a plain node from the previous level costs 1; junctions wait for the closure below.
			for _, u := range prev {
				offer(u)
			}
			for _, v := range sortedKeys(cand) {
				if !junction(v) {
					level = append(level, Reach{ID: v, Hops: h, Via: cand[v]})
				}
			}
			cand = map[string]string{}
			for _, r := range level {
				done[r.ID] = true
			}
			for _, r := range level {
				offer(r.ID)
			}
			cand = pickJunctions(cand, junction)
		}
		// Zero-cost closure: settle the smallest-id junction beside the level until none is left.
		for len(cand) > 0 {
			v := ""
			for k := range cand { // order-free: only the minimum is read
				if v == "" || k < v {
					v = k
				}
			}
			level = append(level, Reach{ID: v, Hops: h, Via: cand[v]})
			done[v] = true
			delete(cand, v)
			for _, w := range near(v) {
				if done[w] || !junction(w) {
					continue
				}
				if x, ok := cand[w]; !ok || v < x {
					cand[w] = v
				}
			}
		}
		prev = prev[:0]
		for _, r := range level {
			prev = append(prev, r.ID)
		}
		if h == 0 {
			level = level[1:]
		}
		out = append(out, level...)
	}
	rest := out[1:] // the focus stays first, even when a junction at 0 hops sorts before it
	sort.Slice(rest, func(i, j int) bool {
		if rest[i].Hops != rest[j].Hops {
			return rest[i].Hops < rest[j].Hops
		}
		return rest[i].ID < rest[j].ID
	})
	return out
}

// pickJunctions keeps only the junction candidates.
func pickJunctions(c map[string]string, junction func(string) bool) map[string]string {
	for k := range c {
		if !junction(k) {
			delete(c, k)
		}
	}
	return c
}

// Path returns the ids from the focus to the target to by following Via, focus first, or nil when to is not in reaches.
func Path(reaches []Reach, to string) []string {
	via := make(map[string]string, len(reaches))
	for _, r := range reaches {
		via[r.ID] = r.Via
	}
	if _, ok := via[to]; !ok {
		return nil
	}
	var rev []string
	for id := to; ; id = via[id] {
		rev = append(rev, id)
		if via[id] == "" {
			break
		}
	}
	for i, j := 0, len(rev)-1; i < j; i, j = i+1, j-1 {
		rev[i], rev[j] = rev[j], rev[i]
	}
	return rev
}
