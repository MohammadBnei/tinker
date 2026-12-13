package themejson

import (
	"os"
	"slices"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/tick/present/theme"
)

func sandbox(t *testing.T) theme.Theme {
	t.Helper()
	b, err := os.ReadFile("../testdata/sandbox.json")
	if err != nil {
		t.Fatal(err)
	}
	th, err := Decode(b)
	if err != nil {
		t.Fatal(err)
	}
	return th
}

func TestSandboxKeepsTheRules(t *testing.T) {
	if errs := theme.Check(sandbox(t)); len(errs) != 0 {
		t.Fatalf("sandbox theme: %v", errs)
	}
}

func TestDecodeRefusesUnknownField(t *testing.T) {
	if _, err := Decode([]byte(`{"nmae":"x"}`)); err == nil {
		t.Fatal("unknown field accepted")
	}
}

// Each rule has a failing case: edit a decoded sandbox, expect exactly the message.
func TestRulesFail(t *testing.T) {
	cases := []struct {
		name string
		edit func(*theme.Theme)
		want string
	}{
		{"status missing", func(t *theme.Theme) { delete(t.Status, "failed") }, "status.failed: missing"},
		{"nodeState missing", func(t *theme.Theme) { delete(t.NodeState, "win") }, "nodeState.win: missing"},
		{"form missing", func(t *theme.Theme) { delete(t.Form, "Store") }, "form.Store: missing"},
		{"behaviour plain missing", func(t *theme.Theme) { delete(t.Behaviour, "plain") }, "behaviour.plain: missing"},
		{"mark missing", func(t *theme.Theme) { delete(t.Mark, "stale") }, "mark.stale: missing"},
		{"link missing", func(t *theme.Theme) { delete(t.Link, "wish") }, "link.wish: missing"},
		{"key missing", func(t *theme.Theme) { delete(t.Key, "slot4") }, "key.slot4: missing"},
		{"unknown name", func(t *theme.Theme) { t.Mark["glow"] = theme.Look{} }, "mark.glow: not a name"},
		{"hue on a mark", func(t *theme.Theme) { t.Mark["unknown"] = theme.Look{Hue: "#0072b2", Glyph: "?"} },
			"mark.unknown: a hue only on a status (or a status-like node state, with a status hue)"},
		{"hue on a form", func(t *theme.Theme) { t.Form["Thing"] = theme.Look{Hue: "#123456", Glyph: "o"} },
			"form.Thing: a hue only on a status (or a status-like node state, with a status hue)"},
		{"state hue not a status hue", func(t *theme.Theme) { t.NodeState["win"] = theme.Look{Hue: "#123456", Glyph: "✓"} },
			"nodeState.win: a hue only on a status (or a status-like node state, with a status hue)"},
		{"held may not take a hue", func(t *theme.Theme) { t.NodeState["held"] = theme.Look{Hue: "#0072b2", Glyph: "◆"} },
			"nodeState.held: a hue only on a status (or a status-like node state, with a status hue)"},
		{"hue without glyph", func(t *theme.Theme) { t.Status["ok"] = theme.Look{Hue: "#0072b2"} },
			"status.ok: a hue needs a glyph"},
		{"status without glyph", func(t *theme.Theme) { t.Status["expired"] = theme.Look{Hue: "", Glyph: ""} },
			"status.expired: a status needs a glyph"},
		{"duplicate glyph", func(t *theme.Theme) { t.Status["pending"] = theme.Look{Hue: "#e69f00", Glyph: "✓"} },
			"status.pending: glyph ✓ is also ok's"},
		{"key hue is a status hue", func(t *theme.Theme) { t.Key["slot2"] = "#d55e00" },
			"key.slot2: #d55e00 is a status hue"},
		{"bad hex", func(t *theme.Theme) { t.Key["slot1"] = "red" }, "key.slot1: red is not #rrggbb"},
		{"bad background", func(t *theme.Theme) { t.Background = "#12345" }, "background #12345 is not #rrggbb"},
	}
	for _, c := range cases {
		th := sandbox(t)
		c.edit(&th)
		if errs := theme.Check(th); !slices.Contains(errs, c.want) {
			t.Errorf("%s: want %q in %q", c.name, c.want, strings.Join(errs, " | "))
		}
	}
}
