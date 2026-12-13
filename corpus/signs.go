// Package corpus is Tinker's v0 sign language for writing a system down: the 30 signs, the corpus types, the rules that
// say when a corpus breaks the language (Validate), and the Schema that makes a corpus a graph. It sits under the same
// fence as tick: no fmt, reflect, encoding/json, regexp or syscall/js. Decoding JSON lives in corpus/corpusjson.
package corpus

// Sign is one thing the viewer can draw. Kind says which slot it fills ("form", "container", "link", "aspect", "param",
// "status", "evidence"); Motion says using it can make something move; Hue says using it puts a status hue on screen.
type Sign struct {
	Name, Kind string
	Motion     bool
	Hue        bool
	Meaning    string
}

// Signs are the 30 signs, in lexicon.ts order.
var Signs = []Sign{
	{"Thing", "form", false, false, "A persistent entity that can hold a state."},
	{"Store", "form", false, false, "Holds a keyed set or a count, shown as a count badge."},
	{"When", "form", false, false, "A condition or rule that fires when its premises hold."},
	{"Zone", "container", false, false, "Where things live; it names their category."},
	{"Block", "container", false, false, "A lidded box entered only through its ports."},
	{"cause", "link", true, false, "A triggers B; it carries no object."},
	{"flow", "link", true, false, "An object moves from A to B and stays there, through a queue."},
	{"wish", "link", true, false, "A asks B, the authority; the answer can be pending or expire."},
	{"related", "link", false, false, "A static line between related things; it carries nothing."},
	{"event", "aspect", true, false, "Something happened; drawn as a token on a link."},
	{"state", "aspect", false, false, "A held claim, set by one cause and cleared by another."},
	{"history", "aspect", false, false, "A trail plus a log of what happened."},
	{"key", "param", false, false, "Claims are keyed by this subject, and the newest version wins."},
	{"groupBy", "param", false, false, "A Store folds its keys into groups by these labels."},
	{"capacity", "param", false, false, "How many items a flow queue holds before it applies backpressure."},
	{"duration", "param", false, false, "How long a Wait or a Block takes, shown on a drain arc."},
	{"period", "param", false, false, "How often a loop or a clock turns."},
	{"reason", "param", false, false, "Why a held state holds."},
	{"clears", "param", false, false, "This cause clears the target's held state."},
	{"port", "param", false, false, "A member of a Block that outside links may attach to."},
	{"loop", "param", true, false, "The Block is a ring that turns at its period."},
	{"ok", "status", false, true, "Status ok: a check glyph in blue."},
	{"pending", "status", false, true, "Status pending: an hourglass glyph in orange."},
	{"failed", "status", false, true, "Status failed: a cross glyph in vermillion."},
	{"expired", "status", false, true, "Status expired: a dash glyph in grey; only a wish expires."},
	{"simulated", "evidence", false, false, "The fact comes from the simulation."},
	{"live", "evidence", false, false, "The fact is read live, with an age."},
	{"recorded", "evidence", false, false, "The fact is replayed from a record."},
	{"derived", "evidence", false, false, "The fact is computed from other facts."},
	{"absent", "evidence", false, false, "Unknown: no claim exists; drawn as a hollow outline with no hue."},
}

// SignNames are the names of that kind, in Signs order.
func SignNames(kind string) []string {
	var out []string
	for _, s := range Signs {
		if s.Kind == kind {
			out = append(out, s.Name)
		}
	}
	return out
}

// Rules are the 9 When.rule names, frozen from rules.ts: the corpora's vocabulary, whatever the tick calls its kinds.
var Rules = []string{"button", "clock", "relay", "and", "not", "latch", "counter", "wait", "hold"}
