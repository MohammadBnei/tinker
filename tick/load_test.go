package tick

import "testing"

func TestMarkingRefusals(t *testing.T) {
	item := func(kv Item) Item {
		if kv.Subject == "" {
			kv.Subject = "x"
		}
		if kv.Version == 0 {
			kv.Version = 1
		}
		if kv.From == "" {
			kv.From = "src"
		}
		if kv.At == "" {
			kv.At = "a"
		}
		return kv
	}
	cases := []struct {
		code string
		m    Marking
	}{
		{CodeMarking, Marking{Tick: -1, TickSeconds: 1}},
		{CodeMarking, Marking{Seq: -1, TickSeconds: 1}},
		{CodeMarking, Marking{}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{Subject: "a@b"})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{}), item(Item{})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{Version: -1})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{Since: 1})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{From: "a"})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{At: "st"})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{At: "src>a"})}}},
		{CodeItem, Marking{Tick: 1, TickSeconds: 1, Items: []Item{item(Item{At: "src>a", Arrive: 3})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{Arrive: 1})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{WaitUntil: 1})}}},
		{CodeItem, Marking{TickSeconds: 1, Items: []Item{item(Item{Ending: "draw"})}}},
		{CodeItem, Marking{Tick: 1, TickSeconds: 1, Items: []Item{item(Item{At: "src>a", Arrive: 1, Ending: "win"})}}},
		{CodeClaim, Marking{TickSeconds: 1, Claims: []Claim{{Node: "a"}}}},
		{CodeClaim, Marking{TickSeconds: 1, Claims: []Claim{{Node: "nope"}}}},
		{CodeClaim, Marking{TickSeconds: 1, Claims: []Claim{{Node: "st", Key: "x@1"}}}},
		{CodeClaim, Marking{TickSeconds: 1, Claims: []Claim{{Node: "st", Since: 1}}}},
		{CodeClaim, Marking{TickSeconds: 1, Claims: []Claim{{Node: "st"}, {Node: "st"}}}},
		{CodeFell, Marking{TickSeconds: 1, Fell: []string{"a|x@1"}}},
		{CodeFell, Marking{TickSeconds: 1, Fell: []string{"st"}}},
		{CodeFell, Marking{TickSeconds: 1, Fell: []string{"|x"}}},
		{CodeMem, Marking{TickSeconds: 1, Mem: map[string]int{"c|x": 0}}},
		{CodeMem, Marking{TickSeconds: 1, Mem: map[string]int{"off/ghost": 1}}},
		{CodeMem, Marking{TickSeconds: 1, Mem: map[string]int{"ghost|x": 1}}},
		{CodeMem, Marking{TickSeconds: 1, Mem: map[string]int{"a|x": 1}}},
		{CodeMem, Marking{TickSeconds: 1, Mem: map[string]int{"junk": 1}}},
	}
	for i, c := range cases {
		w := base()
		if !faults(load(w, c.m))[c.code] {
			t.Errorf("case %d: want fault %q, got %v", i, c.code, load(w, c.m))
		}
	}
}

func TestMarkingAccepts(t *testing.T) {
	w := base()
	w.set("a", AttrDelay, "5")
	// an item-scope state keeps a claim keyed by a live item
	w.nodes = append(w.nodes, nd("s", KindState), nd("c", KindCount, AttrN, "2"))
	w.edges = append(w.edges, ed(EdgeCause, "a", "s"))
	m := Marking{
		Tick: 2, Seq: 1, TickSeconds: 1,
		Items: []Item{
			{Subject: "x", Version: 1, At: "a", Since: 1, From: "src", WaitUntil: 3},
			{Subject: "y", Version: 2, At: "src>a", Since: 1, From: "src", Arrive: 2},
			{Subject: "z", Version: 1, At: "done", Since: 0, From: "src", Ending: "win"},
		},
		Claims: []Claim{{Node: "st"}, {Node: "s", Key: "x@1", Since: 1}},
		Fell:   []string{"s|y@1"},
		Mem:    map[string]int{"c|x": 1, "off/st": 2},
	}
	if err := load(w, m); err != nil {
		t.Fatal(err)
	}
}
