// Package v5json reads v5 world JSON into tick's nodes, edges and marking. It uses encoding/json, so tick never
// imports it: it is for Go hosts and tests, not the wasm path. The mapping is tick/v5doc's.
package v5json

import (
	"encoding/json"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
	"git.bnei.dev/MohammadBnei/tinker/tick/v5doc"
)

// CodeDecode is the fault code of everything Decode refuses before tick.Load sees the world.
const CodeDecode = v5doc.CodeDecode

// Load decodes a v5 world and runs it through tick.Load.
func Load(b []byte) (*graph.Graph, tick.Marking, error) {
	ns, es, m, err := Decode(b)
	if err != nil {
		return nil, tick.Marking{}, err
	}
	return tick.Load(ns, es, m)
}

// Decode parses the JSON and maps it with v5doc.Decode.
func Decode(b []byte) ([]graph.Node, []graph.Edge, tick.Marking, error) {
	var doc any
	if err := json.Unmarshal(b, &doc); err != nil {
		return nil, nil, tick.Marking{}, &graph.Fault{Code: CodeDecode, Say: err.Error()}
	}
	return v5doc.Decode(doc)
}
