package present

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
	"git.bnei.dev/MohammadBnei/tinker/tick/v5json"
)

type viewStory struct {
	Preset  string
	Ticks   int
	Presses []struct {
		At     int
		Target string
		Actor  string
		Key    *string
		Set    *bool
	}
}

// viewLine is VIEW.md's line: chain and why for every item, ended ones too, and the view, keys sorted.
func viewLine(g *graph.Graph, m tick.Marking, log []tick.Event) []byte {
	var subjects []string
	for _, i := range m.Items {
		subjects = append(subjects, i.Subject)
	}
	slices.Sort(subjects)
	b := []byte(`{"chain":{`)
	for i, s := range subjects {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(graph.AppendString(b, s), ':', '[')
		for j, st := range WhyChain(g, m, log, s) {
			if j > 0 {
				b = append(b, ',')
			}
			b = graph.AppendString(b, st.Line)
		}
		b = append(b, ']')
	}
	b = append(b, `},"view":`...)
	b = AppendView(b, Present(g, m, log, Opts{}))
	b = append(b, `,"why":{`...)
	for i, s := range subjects {
		if i > 0 {
			b = append(b, ',')
		}
		b = AppendCard(append(graph.AppendString(b, s), ':'), WhyCard(g, m, log, Entry{Subject: s}, nil))
	}
	return append(b, "}}"...)
}

// play replays a viewStory and returns the view line of every tick.
func playViews(t *testing.T, s viewStory) [][]byte {
	t.Helper()
	pb, err := os.ReadFile("../../presets/" + s.Preset + ".json")
	if err != nil {
		t.Fatal(err)
	}
	g, m, err := v5json.Load(pb)
	if err != nil {
		t.Fatal(err)
	}
	var log []tick.Event
	var out [][]byte
	for tk := 0; tk < s.Ticks; tk++ {
		var wishes []tick.Wish
		for _, p := range s.Presses {
			if p.At == tk {
				wishes = append(wishes, tick.Wish{Target: p.Target, Actor: p.Actor, Key: p.Key, Set: p.Set})
			}
		}
		var es []tick.Event
		m, es = tick.Step(g, m, wishes, nil)
		log = append(log, es...)
		out = append(out, viewLine(g, m, log))
	}
	return out
}

// Every viewStory, every tick: the sha256 of the Go view line is the golden's. A mismatch prints the viewStory, the tick and
// the Go line; diff it against bun tick/testdata/record.ts --dump <viewStory> <tick>.
func TestViewGoldens(t *testing.T) {
	files, _ := filepath.Glob("../../scenarios/*/*.json")
	if len(files) != 56 {
		t.Fatalf("want 56 stories, got %d", len(files))
	}
	for _, f := range files {
		name := filepath.Base(filepath.Dir(f)) + "/" + strings.TrimSuffix(filepath.Base(f), ".json")
		t.Run(name, func(t *testing.T) {
			var s viewStory
			sb, err := os.ReadFile(f)
			if err == nil {
				err = json.Unmarshal(sb, &s)
			}
			if err != nil {
				t.Fatal(err)
			}
			gb, err := os.ReadFile("../testdata/golden/" + name + ".view.sha")
			if err != nil {
				t.Fatal(err)
			}
			want := strings.Split(strings.TrimSuffix(string(gb), "\n"), "\n")
			got, again := playViews(t, s), playViews(t, s)
			if len(got) != len(want) {
				t.Fatalf("got %d lines, want %d", len(got), len(want))
			}
			bad := 0
			for i, line := range got {
				if string(line) != string(again[i]) {
					t.Fatalf("%s tick %d: two runs differ", name, i+1)
				}
				sum := sha256.Sum256(line)
				if hex.EncodeToString(sum[:]) != want[i] && bad < 2 {
					bad++
					t.Errorf("%s tick %d differs; bun tick/testdata/record.ts --dump %s %d; Go line:\n%s", name, i+1, name, i+1, line)
				}
			}
		})
	}
}
