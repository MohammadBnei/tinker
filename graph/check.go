package graph

import (
	"cmp"
	"errors"
	"slices"
)

// Check reports every fault in the schema itself, as *Fault values with CodeSchema joined by errors.Join, sorted by
// At then Say. It returns nil when the schema is sound.
func (s Schema) Check() error {
	var fs []*Fault
	bad := func(at, say string) { fs = append(fs, &Fault{Code: CodeSchema, At: at, Say: say}) }

	nodes := map[string]bool{}
	for _, k := range s.Nodes {
		switch {
		case k.Name == "":
			bad("", "a node kind has an empty name")
		case nodes[k.Name]:
			bad(k.Name, "node kind declared twice")
		}
		nodes[k.Name] = true
	}

	edges := map[string]bool{}
	for _, k := range s.Edges {
		switch {
		case k.Name == "":
			bad("", "an edge kind has an empty name")
		case edges[k.Name]:
			bad(k.Name, "edge kind declared twice")
		}
		edges[k.Name] = true

		for _, end := range []struct {
			label string
			kinds []string
		}{{"A", k.A}, {"B", k.B}} {
			if len(end.kinds) == 0 {
				bad(k.Name, "end "+end.label+" lists no node kind")
			}
			for _, n := range end.kinds {
				if !nodes[n] {
					bad(k.Name, "end "+end.label+" names undeclared node kind "+n)
				}
			}
		}
		if k.Symmetric && k.Acyclic {
			bad(k.Name, "a kind cannot be both symmetric and acyclic")
		}
		if k.Symmetric && !sameSet(k.A, k.B) {
			bad(k.Name, "a symmetric kind needs A and B to be the same set")
		}
		if k.MaxIn < 0 {
			bad(k.Name, "MaxIn is below 0")
		}
		seen := map[string]bool{}
		for _, t := range k.Trust {
			if t != Checked && t != Unchecked {
				bad(k.Name, "trust value "+t+" is neither checked nor unchecked")
			} else if seen[t] {
				bad(k.Name, "trust value "+t+" is repeated")
			}
			seen[t] = true
		}
	}

	ev := map[string]bool{}
	for _, e := range s.Evidence {
		switch {
		case e == "":
			bad("", "an evidence kind has an empty name")
		case ev[e]:
			bad(e, "evidence kind declared twice")
		}
		ev[e] = true
	}

	slices.SortStableFunc(fs, func(x, y *Fault) int {
		if c := cmp.Compare(x.At, y.At); c != 0 {
			return c
		}
		return cmp.Compare(x.Say, y.Say)
	})
	errs := make([]error, len(fs))
	for i, f := range fs {
		errs[i] = f
	}
	return errors.Join(errs...)
}

// sameSet reports whether a and b hold the same names, ignoring order and repeats.
func sameSet(a, b []string) bool {
	in := func(xs []string, v string) bool {
		for _, x := range xs {
			if x == v {
				return true
			}
		}
		return false
	}
	for _, v := range a {
		if !in(b, v) {
			return false
		}
	}
	for _, v := range b {
		if !in(a, v) {
			return false
		}
	}
	return true
}
