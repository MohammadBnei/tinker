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

type story struct {
	Preset  string
	Ticks   int
	Presses []struct {
		At     int
		Target string
		Actor  string
		Key    *string
		Set    *bool
	}
	Events []string
}

// play runs a story on its preset and returns the golden it should match: a line per tick, then the final world,
// and the event lines.
func play(t *testing.T, s story) (lines []string, events []string) {
	t.Helper()
	b, err := os.ReadFile("../../presets/" + s.Preset + ".json")
	if err != nil {
		t.Fatal(err)
	}
	g, m, err := Load(b)
	if err != nil {
		t.Fatal(err)
	}
	for tk := 0; tk < s.Ticks; tk++ {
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
	return append(lines, string(tick.ExportV5(g, m))), events
}

// Every story's golden is what Step writes, tick by tick and in the final world, twice over, and its event lines
// are the story's.
func TestGoldens(t *testing.T) {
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
			gb, err := os.ReadFile("../testdata/golden/" + name + ".jsonl")
			if err != nil {
				t.Fatal(err)
			}
			want := strings.Split(strings.TrimSuffix(string(gb), "\n"), "\n")
			got, events := play(t, s)
			again, _ := play(t, s)
			if strings.Join(got, "\n") != strings.Join(again, "\n") {
				t.Fatal("two runs differ")
			}
			if strings.Join(events, "\n") != strings.Join(s.Events, "\n") {
				t.Errorf("event lines differ:\n got %q\nwant %q", events, s.Events)
			}
			if len(got) != len(want) {
				t.Fatalf("got %d lines, want %d", len(got), len(want))
			}
			for i := range want {
				if got[i] != want[i] {
					j := 0
					for j < len(want[i]) && j < len(got[i]) && got[i][j] == want[i][j] {
						j++
					}
					lo := max(j-150, 0)
					t.Errorf("line %d (tick %d) differs at byte %d:\n got ...%.400s\nwant ...%.400s", i, i+1, j, got[i][lo:], want[i][lo:])
					return
				}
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
