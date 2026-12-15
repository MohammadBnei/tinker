package present

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
	"git.bnei.dev/MohammadBnei/tinker/tick/v5json"
)

type viewStory struct {
	Preset  string `json:"preset"`
	Ticks   int    `json:"ticks"`
	Presses []struct {
		At     int     `json:"at"`
		Target string  `json:"target"`
		Actor  string  `json:"actor"`
		Key    *string `json:"key"`
		Set    *bool   `json:"set"`
	} `json:"presses"`
	Why  map[string]map[string][]string `json:"why"`  // tick -> subject -> the story's why lines
	View map[string]viewWant            `json:"view"` // tick -> what the view must carry (only what the story names)
}

// viewWant pins a few fields of one tick's view, never the whole view (plan/16: no world snapshots): the wait and
// delay fills [k, n], the gate exit order per link id, the status line and a node's detail text.
type viewWant struct {
	Fill   map[string][2]int `json:"fill"`
	Order  map[string]int    `json:"order"`
	Status string            `json:"status"`
	Detail map[string]string `json:"detail"`
}

// viewLine is one line per tick: chain and why for every item, ended ones too, and the view, keys sorted.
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
	for tk := range s.Ticks {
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
		if w, ok := s.View[strconv.Itoa(tk+1)]; ok {
			v := Present(g, m, log, Opts{})
			for id, f := range w.Fill {
				if v.Fill[id] != f {
					t.Errorf("%s tick %d fill %s: got %v, want %v", s.Preset, tk+1, id, v.Fill[id], f)
				}
			}
			for id, o := range w.Order {
				if v.Order[id] != o {
					t.Errorf("%s tick %d order %s: got %d, want %d", s.Preset, tk+1, id, v.Order[id], o)
				}
			}
			if w.Status != "" && v.Status != w.Status {
				t.Errorf("%s tick %d status: got %q, want %q", s.Preset, tk+1, v.Status, w.Status)
			}
			for id, d := range w.Detail {
				for _, n := range v.Nodes {
					if n.ID == id && n.Detail != d {
						t.Errorf("%s tick %d detail %s: got %q, want %q", s.Preset, tk+1, id, n.Detail, d)
					}
				}
			}
		}
		for subject, want := range s.Why[strconv.Itoa(tk+1)] {
			var got []string
			for _, st := range WhyChain(g, m, log, subject) {
				got = append(got, st.Line)
			}
			if !slices.Equal(got, want) {
				t.Errorf("%s tick %d why:\n got %q\nwant %q", s.Preset, tk+1, got, want)
			}
		}
	}
	return out
}

// Every story, every tick: the view line (view, why cards and chains of every item) is valid JSON and the same on two
// runs, and the story's own why lines are what WhyChain says. No golden: the story files are the expectation.
func TestStoriesView(t *testing.T) {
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
			got, again := playViews(t, s), playViews(t, s)
			if len(got) != s.Ticks {
				t.Fatalf("got %d lines, want %d", len(got), s.Ticks)
			}
			for i, line := range got {
				if !json.Valid(line) {
					t.Fatalf("%s tick %d: not valid JSON:\n%s", name, i+1, line)
				}
				if string(line) != string(again[i]) {
					t.Fatalf("%s tick %d: two runs differ", name, i+1)
				}
			}
		})
	}
}
