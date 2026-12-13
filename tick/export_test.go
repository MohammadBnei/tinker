package tick

import (
	"strconv"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

func TestExportV5(t *testing.T) {
	w := base()
	w.set("a", AttrX, "12.5", AttrDelay, "3", AttrLabel, "q\"\n\b")
	w.edges = append(w.edges, ed(EdgeCause, "a", "st"), ed(EdgeFlow, "src", "done", AttrWhen, "st,!btn", AttrBump, "true"))
	m := Marking{
		Tick: 2, Seq: 1, TickSeconds: 1,
		Items:  []Item{{Subject: "x", Version: 1, At: "a", Since: 1, From: "src", WaitUntil: 3}, {Subject: "y", Version: 2, At: "src>a", Since: 1, From: "src", Arrive: 2, Ending: ""}},
		Claims: []Claim{{Node: "st", Key: "x@1", Since: 1}},
		Mem:    map[string]int{"off/st": 2, "off/a": 1},
	}
	g, m, err := Load(w.nodes, w.edges, m)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"claims":[{"key":"x@1","node":"st","since":1}],"fell":[],` +
		`"items":[{"at":"a","from":"src","since":1,"subject":"x","version":1,"waitUntil":3},{"arrive":2,"at":"src>a","from":"src","since":1,"subject":"y","version":2}],` +
		`"links":[{"a":"you","b":"src","id":"you!src","kind":"wish"},{"a":"src","b":"a","id":"src>a","kind":"flow"},{"a":"a","b":"done","id":"a>done","kind":"flow"},` +
		`{"a":"a","b":"st","id":"a~st","kind":"cause"},{"a":"src","b":"done","bump":true,"id":"src>done","kind":"flow","when":["st","!btn"]}],` +
		`"mem":{"off/a":1,"off/st":2},` +
		`"nodes":[{"form":"Thing","id":"you","label":"you","x":0,"z":0},{"behaviour":"press","form":"Thing","id":"src","label":"src","x":0,"z":0},` +
		`{"form":"Thing","id":"a","label":"q\"\n\b","params":{"delay":3},"x":12.5,"z":0},{"form":"Thing","id":"done","label":"done","outcome":"win","x":0,"z":0},` +
		`{"behaviour":"state","form":"Thing","id":"st","label":"st","x":0,"z":0},{"behaviour":"press","form":"When","id":"btn","label":"btn","x":0,"z":0},` +
		`{"behaviour":"clock","form":"When","id":"clk","label":"clk","params":{"period":4,"phase":0},"x":0,"z":0}],` +
		`"seq":1,"tick":2,"tickSeconds":1,"v":5}`
	if got := string(ExportV5(g, m)); got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
}

// Ids sort against ord from the eleventh node on: the export follows ord, as an integer.
func TestExportFollowsOrd(t *testing.T) {
	var ns []graph.Node
	for i := 0; i < 12; i++ {
		ns = append(ns, nd("n"+strconv.Itoa(11-i), KindThing)) // n11 first ... n0 last
	}
	for i := range ns {
		ns[i].Attrs[AttrOrd] = strconv.Itoa(i)
	}
	g, m, err := Load(ns, nil, m1)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := inOrder(g)
	for i, n := range got {
		if n.ID != "n"+strconv.Itoa(11-i) {
			t.Fatalf("position %d is %s", i, n.ID)
		}
	}
	_ = m
}
