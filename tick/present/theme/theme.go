// Package theme owns the theme rules a projector's look must keep: every name the library exports has a look, hue
// belongs to status alone ("trust is never a hue"), and every status and every hue comes with a glyph (plan B8, so
// colour never carries a meaning by itself). The colour math (contrast, deuteranopia) stays in the TS projector.
// The package imports nothing: a Theme is decoded from JSON in theme/themejson, so the core keeps the TinyGo fence.
package theme

import "sort"

// The names a theme must cover. Go owns them; present.ts holds the same lists until slice 4 deletes it.
// ponytail: tick/present will export its own NodeStates, Statuses, Marks and KeySlots; point these at them then.
var (
	Statuses   = []string{"ok", "pending", "failed", "expired"}
	NodeStates = []string{"idle", "held", "waiting", "yourTurn", "win", "fail"}
	Forms      = []string{"Thing", "Store", "When"}
	Behaviours = []string{"press", "state", "queue", "any", "all", "clock", "count", "wait", "plain"}
	Marks      = []string{"unknown", "stale", "switch"}
	LinkKinds  = []string{"flow", "cause", "wish"}
	KeySlots   = []string{"slot1", "slot2", "slot3", "slot4"}
)

// Look is one name's look: a hue (#rrggbb), a glyph and a shape, each the projector's own.
type Look struct {
	Hue   string `json:"hue,omitempty"`
	Glyph string `json:"glyph,omitempty"`
	Shape string `json:"shape,omitempty"`
}

// LinkLook is a link kind's line: a texture (solid, dashed, dotted) and whether it ends in an arrow.
type LinkLook struct {
	Texture string `json:"texture"`
	Arrow   bool   `json:"arrow"`
}

// Theme is a projector's looks for every name the library exports. Words and Skins are checked against a world's
// ids by the TS projector; here they only ride along.
type Theme struct {
	Name       string              `json:"name"`
	Background string              `json:"background"`
	Status     map[string]Look     `json:"status"`
	NodeState  map[string]Look     `json:"nodeState"`
	Form       map[string]Look     `json:"form"`
	Behaviour  map[string]Look     `json:"behaviour"`
	Mark       map[string]Look     `json:"mark"`
	Link       map[string]LinkLook `json:"link"`
	Key        map[string]string   `json:"key"`
	Words      map[string]string   `json:"words,omitempty"`
	Skins      map[string]string   `json:"skins,omitempty"`
}

// Check lists every way t breaks the rules, not only the first; nil when it keeps them all. The messages are
// checkTheme's (present.ts). An empty Hue is no hue (omitempty), and checkTheme reads ” the same way.
//  1. Coverage: every name in every set has an entry, and no entry names something else.
//  2. Hue for status only: a hue sits on a status, or on a status-like node state (waiting, yourTurn, win, fail)
//     with a status's hue; every hue and every status has a glyph.
//  3. Each meaning shown once: glyphs are unique within a set, and no key hue is a status hue.
func Check(t Theme) []string {
	var errs []string
	add := func(s string) { errs = append(errs, s) }

	covered := func(set string, names []string, has func(string) bool, keys []string) {
		for _, n := range names {
			if !has(n) {
				add(set + "." + n + ": missing")
			}
		}
		sort.Strings(keys)
		for _, k := range keys {
			if !contains(names, k) {
				add(set + "." + k + ": not a name")
			}
		}
	}
	looks := []struct {
		set     string
		names   []string
		entries map[string]Look
	}{
		{"status", Statuses, t.Status},
		{"nodeState", NodeStates, t.NodeState},
		{"form", Forms, t.Form},
		{"behaviour", Behaviours, t.Behaviour},
		{"mark", Marks, t.Mark},
	}
	for _, l := range looks {
		covered(l.set, l.names, func(n string) bool { _, ok := l.entries[n]; return ok }, keysOf(l.entries))
	}
	covered("link", LinkKinds, func(n string) bool { _, ok := t.Link[n]; return ok }, keysOf(t.Link))
	covered("key", KeySlots, func(n string) bool { _, ok := t.Key[n]; return ok }, keysOf(t.Key))

	var statusHues []string
	for _, s := range Statuses {
		if h := t.Status[s].Hue; h != "" {
			statusHues = append(statusHues, h)
		}
	}
	for _, l := range looks {
		glyphs := map[string]string{}
		for _, name := range l.names {
			look, ok := l.entries[name]
			if !ok {
				continue
			}
			if look.Hue != "" {
				if !hex(look.Hue) {
					add(l.set + "." + name + ": hue " + look.Hue + " is not #rrggbb")
				}
				statusLike := l.set == "nodeState" && contains([]string{"waiting", "yourTurn", "win", "fail"}, name) && contains(statusHues, look.Hue)
				if l.set != "status" && !statusLike {
					add(l.set + "." + name + ": a hue only on a status (or a status-like node state, with a status hue)")
				}
				if look.Glyph == "" {
					add(l.set + "." + name + ": a hue needs a glyph")
				}
			}
			if look.Glyph == "" {
				if l.set == "status" && look.Hue == "" {
					add("status." + name + ": a status needs a glyph")
				}
				continue
			}
			if other, dup := glyphs[look.Glyph]; dup {
				add(l.set + "." + name + ": glyph " + look.Glyph + " is also " + other + "'s")
			}
			glyphs[look.Glyph] = name
		}
	}
	if !hex(t.Background) {
		add("background " + t.Background + " is not #rrggbb")
	}
	for _, slot := range KeySlots {
		hue, ok := t.Key[slot]
		if !ok {
			continue
		}
		if !hex(hue) {
			add("key." + slot + ": " + hue + " is not #rrggbb")
		} else if contains(statusHues, hue) {
			add("key." + slot + ": " + hue + " is a status hue")
		}
	}
	return errs
}

func contains(s []string, v string) bool {
	for _, x := range s {
		if x == v {
			return true
		}
	}
	return false
}

func keysOf[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

// hex is #rrggbb, any case.
func hex(s string) bool {
	if len(s) != 7 || s[0] != '#' {
		return false
	}
	for _, c := range []byte(s[1:]) {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F') {
			return false
		}
	}
	return true
}
