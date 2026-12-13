// tinkerwasm is the tick core as a TinyGo module (slice 2: a build check and a size report, not yet the bridge).
// Its one export (main.go, wasm only) runs a small world from Go literals (no encoding/json on this path): it loads
// it, presses its source and steps, then writes the v5 export and the view, so Load, Step and ExportV5 stay live and the printed
// size is the core's own. The world lives here, untagged, so go test covers it.
package main

import (
	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
	"git.bnei.dev/MohammadBnei/tinker/tick/present"
)

// main never runs: a wasm-unknown module is a reactor.
func main() {}

func node(id, kind, x string) graph.Node {
	return graph.Node{ID: id, Kind: kind, Attrs: map[string]string{
		tick.AttrOrd: x, tick.AttrLabel: id, tick.AttrX: x, tick.AttrZ: "0"}}
}

func link(kind, a, b, ord string) graph.Edge {
	return graph.Edge{Kind: kind, A: a, B: b, Attrs: map[string]string{tick.AttrOrd: ord}}
}

// world loads the one-item world, steps it for ticks ticks, a press of its source on the first, and returns the
// length of its v5 export, or -1 if the world is refused.
func world(ticks int32) int32 {
	done := node("done", tick.KindThing, "3")
	done.Attrs[tick.AttrOutcome] = "win"
	g, m, err := tick.Load(
		[]graph.Node{node("you", tick.KindThing, "0"), node("src", tick.KindSource, "1"), node("a", tick.KindThing, "2"), done},
		[]graph.Edge{link(tick.EdgeWish, "you", "src", "0"), link(tick.EdgeFlow, "src", "a", "1"), link(tick.EdgeFlow, "a", "done", "2")},
		tick.Marking{TickSeconds: 1})
	if err != nil {
		return -1
	}
	wishes := []tick.Wish{{Target: "src", Actor: "you"}}
	var log []tick.Event
	for i := int32(0); i < ticks; i++ {
		var es []tick.Event
		m, es = tick.Step(g, m, wishes, nil)
		log = append(log, es...)
		wishes = nil
	}
	// the view line rides along, so the size report includes present
	return int32(len(tick.ExportV5(g, m)) + len(present.AppendView(nil, present.Present(g, m, log, present.Opts{}))))
}
