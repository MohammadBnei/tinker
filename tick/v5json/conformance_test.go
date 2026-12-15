package v5json

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/tick"
)

type seqTick struct {
	Seq  int `json:"seq"`
	Tick int `json:"tick"`
}

type story struct {
	Preset  string `json:"preset"`
	Ticks   int    `json:"ticks"`
	Presses []struct {
		At     int     `json:"at"`
		Target string  `json:"target"`
		Actor  string  `json:"actor"`
		Key    *string `json:"key"`
		Set    *bool   `json:"set"`
	} `json:"presses"`
	Events []string `json:"events"`
	Final  *seqTick `json:"final"` // the marking's seq and tick after the last step, when the story names them
}

// play runs a story on its preset and returns a line per tick, then the final world, and the event lines.
func play(t *testing.T, s story) (lines []string, events []string, final tick.Marking) {
	t.Helper()
	b, err := os.ReadFile("../../presets/" + s.Preset + ".json")
	if err != nil {
		t.Fatal(err)
	}
	g, m, err := Load(b)
	if err != nil {
		t.Fatal(err)
	}
	for tk := range s.Ticks {
		var wishes []tick.Wish
		for _, p := range s.Presses {
			if p.At == tk {
				wishes = append(wishes, tick.Wish{Target: p.Target, Actor: p.Actor, Key: p.Key, Set: p.Set})
			}
		}
		var es []tick.Event
		m, es = tick.Step(g, m, wishes, nil)
		lines = append(lines, `{"events":`+string(tick.ExportEvents(es))+`,"marking":`+string(tick.ExportMarking(m))+"}")
		for _, e := range es {
			events = append(events, tick.EventLine(e))
		}
	}
	return append(lines, string(tick.ExportV5(g, m))), events, m
}

// Every story runs twice to the same bytes, tick by tick and in the final world, and its event lines are the story's
// own text (no golden file: the story is the expectation). This pins events and determinism only, plus the few final
// marking fields a story names ("final"); the world itself is not compared.
func TestStories(t *testing.T) {
	files, _ := filepath.Glob("../../scenarios/*/*.json")
	if len(files) != 56 {
		t.Fatalf("want 56 stories, got %d", len(files))
	}
	for _, f := range files {
		name := filepath.Base(filepath.Dir(f)) + "/" + strings.TrimSuffix(filepath.Base(f), ".json")
		t.Run(name, func(t *testing.T) {
			var s story
			sb, err := os.ReadFile(f)
			if err == nil {
				err = json.Unmarshal(sb, &s)
			}
			if err != nil {
				t.Fatal(err)
			}
			got, events, m := play(t, s)
			again, _, _ := play(t, s)
			if strings.Join(got, "\n") != strings.Join(again, "\n") {
				t.Fatal("two runs differ")
			}
			if strings.Join(events, "\n") != strings.Join(s.Events, "\n") {
				t.Errorf("event lines differ:\n got %q\nwant %q", events, s.Events)
			}
			var fm seqTick
			if err := json.Unmarshal(tick.ExportMarking(m), &fm); err != nil {
				t.Fatal(err)
			}
			if s.Final != nil && fm != *s.Final {
				t.Errorf("final marking: got %+v, want %+v", fm, *s.Final)
			}
		})
	}
}

// Every preset's Baseline is the claims its file carries.
func TestBaselineIsPresetClaims(t *testing.T) {
	for _, f := range presetFiles(t) {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		g, m, err := Load(b)
		if err != nil {
			t.Fatal(err)
		}
		got := tick.ExportMarking(tick.Marking{Claims: tick.Index(g).Baseline()})
		want := tick.ExportMarking(tick.Marking{Claims: m.Claims})
		if !bytes.Equal(got, want) {
			t.Errorf("%s: baseline %s, file %s", f, got, want)
		}
	}
}
