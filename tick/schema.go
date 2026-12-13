package tick

import "git.bnei.dev/MohammadBnei/tinker/graph"

// with lists the attrs every node kind carries, then extra.
func with(extra ...string) []string {
	return append([]string{AttrOrd, AttrLabel, AttrX, AttrZ}, extra...)
}

// Schema is the tick's vocabulary. No kind is a junction (Step never walks) and no edge carries trust or evidence.
// The rules it cannot state (attr values, ranges, scope) are Check's.
var Schema = graph.Schema{
	Name: "tick",
	Nodes: []graph.NodeKind{
		{Name: KindThing, Attrs: with(AttrCapacity, AttrDelay, AttrOutcome, AttrPrompt, AttrRoute)},
		{Name: KindSource, Attrs: with(AttrSubject, AttrPrompt, AttrRoute)},
		{Name: KindState, Attrs: with(AttrStart)},
		{Name: KindQueue, Attrs: with(AttrCapacity, AttrPrompt, AttrRoute)},
		{Name: KindButton, Attrs: with()},
		{Name: KindAny, Attrs: with()},
		{Name: KindAll, Attrs: with(AttrK)},
		{Name: KindClock, Attrs: with(AttrPeriod, AttrPhase)},
		{Name: KindCount, Attrs: with(AttrN)},
		{Name: KindWait, Attrs: with(AttrDelay)},
	},
	Edges: []graph.EdgeKind{
		{Name: EdgeFlow, A: []string{KindThing, KindSource, KindQueue}, B: []string{KindThing, KindQueue},
			Attrs: []string{AttrOrd, AttrWhen, AttrFrom, AttrBump}},
		{Name: EdgeCause,
			A:     []string{KindThing, KindSource, KindState, KindQueue, KindButton, KindAny, KindAll, KindClock, KindCount, KindWait},
			B:     []string{KindState, KindSource, KindAny, KindAll, KindCount, KindWait},
			Attrs: []string{AttrOrd, AttrNot}},
		{Name: EdgeWish, A: []string{KindThing}, B: []string{KindButton, KindSource},
			Attrs: []string{AttrOrd, AttrAuthority}},
	},
}
