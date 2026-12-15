package present

import (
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

// A run is a world played tick by tick: ms[t] is the marking after t steps and logs[t] every event up to then.
type run struct {
	g    *graph.Graph
	ms   []tick.Marking
	logs [][]tick.Event
}

func (r *run) at(t int) (tick.Marking, []tick.Event) { return r.ms[t], r.logs[t] }

func (r *run) line(t int, subject string) string {
	m, log := r.at(t)
	c := WhyCard(r.g, m, log, Entry{Subject: subject}, nil)
	if len(c.Lines) == 0 {
		return ""
	}
	return c.Lines[0]
}

func ks(s string) *string { return &s }
func bp(b bool) *bool     { return &b }

func play(t *testing.T, world []byte, ticks int, at map[int][]tick.Wish) *run {
	t.Helper()
	g, m, err := v5json.Load(world)
	if err != nil {
		t.Fatal(err)
	}
	r := &run{g: g, ms: []tick.Marking{m}, logs: [][]tick.Event{nil}}
	var log []tick.Event
	for tk := range ticks {
		var es []tick.Event
		m, es = tick.Step(g, m, at[tk], nil)
		log = append(log, es...)
		r.ms = append(r.ms, m)
		r.logs = append(r.logs, slices.Clone(log))
	}
	return r
}

func preset(t *testing.T, name string, ticks int, at map[int][]tick.Wish) *run {
	t.Helper()
	b, err := os.ReadFile("../../presets/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	return play(t, b, ticks, at)
}

func owner(target string, set ...bool) tick.Wish {
	w := tick.Wish{Target: target, Actor: tick.Owner}
	if len(set) > 0 {
		w.Set = bp(set[0])
	}
	return w
}

func eq(t *testing.T, got, want []string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("got  %q\nwant %q", got, want)
	}
}

func lines(s []WhyStep) []string {
	var out []string
	for _, x := range s {
		out = append(out, x.Line)
	}
	return out
}

// The 21 stories that carry a why: WhyChain's lines at each asked tick are the story's.
func TestStoryWhy(t *testing.T) {
	files, _ := filepath.Glob("../../scenarios/*/*.json")
	n := 0
	for _, f := range files {
		var s struct {
			Preset  string `json:"preset"`
			Ticks   int    `json:"ticks"`
			Presses []struct {
				At     int     `json:"at"`
				Target string  `json:"target"`
				Actor  string  `json:"actor"`
				Key    *string `json:"key"`
				Set    *bool   `json:"set"`
			} `json:"presses"`
			Why map[string]map[string][]string `json:"why"`
		}
		b, err := os.ReadFile(f)
		if err == nil {
			err = json.Unmarshal(b, &s)
		}
		if err != nil {
			t.Fatal(err)
		}
		if s.Why == nil {
			continue
		}
		n++
		at := map[int][]tick.Wish{}
		for _, p := range s.Presses {
			at[p.At] = append(at[p.At], tick.Wish{Target: p.Target, Actor: p.Actor, Key: p.Key, Set: p.Set})
		}
		r := preset(t, s.Preset, s.Ticks, at)
		for tk, subjects := range s.Why {
			var ti int
			for _, c := range tk {
				ti = ti*10 + int(c-'0')
			}
			for subject, want := range subjects {
				m, log := r.at(ti)
				eq(t, lines(WhyChain(r.g, m, log, subject)), want)
			}
		}
	}
	if n != 22 {
		t.Fatalf("want 22 stories with a why, got %d", n)
	}
}

func TestNoItem(t *testing.T) {
	r := preset(t, "one-item", 2, map[int][]tick.Wish{0: {{Target: "src", Actor: "you"}}})
	m, log := r.at(2)
	if c := WhyChain(r.g, m, log, "nobody"); len(c) != 0 {
		t.Errorf("chain for no item: %v", c)
	}
	if c := WhyCard(r.g, m, log, Entry{Subject: "nobody"}, nil); len(c.Lines)+len(c.Links) != 0 {
		t.Errorf("card for no item: %v", c)
	}
	if c := WhyCard(r.g, m, log, Entry{Node: "nowhere", Tick: -1}, nil); len(c.Lines)+len(c.Links) != 0 {
		t.Errorf("card for no node: %v", c)
	}
}

func TestAppendCard(t *testing.T) {
	got := string(AppendCard(nil, Card{Lines: []string{"a \"b\" ≥"}, Links: nil}))
	if want := `{"lines":["a \"b\" ≥"],"links":[]}`; got != want {
		t.Errorf("got %s want %s", got, want)
	}
}

func TestChip(t *testing.T) {
	if Chip("101@1") != "#101" || Chip("101@2") != "#101@2" || Chip("a@1@1") != "#a@1" {
		t.Error("chip")
	}
}

func TestCardNotLink(t *testing.T) {
	presses := map[int][]tick.Wish{1: {owner("up-n1", false)}}
	c := preset(t, "cluster", 41, presses)
	m, log := c.at(41)
	got := WhyCard(c.g, m, log, Entry{Node: "notready-n1", Tick: -1}, nil)
	eq(t, got.Lines, []string{
		"node-1 NotReady (50 s) went on at tick 7, because node-1 online went off",
		"node-1 online went off at tick 2: you switched it",
	})
	kw := preset(t, "cluster", 41, map[int][]tick.Wish{1: {{Target: "up-n1", Actor: "kwatch", Set: bp(false)}}})
	m, log = kw.at(41)
	eq(t, WhyCard(kw.g, m, log, Entry{Node: "up-n1", Tick: -1}, nil).Lines, []string{"node-1 online went off at tick 2: kwatch switched it"})
	back := preset(t, "cluster", 44, map[int][]tick.Wish{1: {owner("up-n1", false)}, 41: {owner("up-n1", true)}})
	m, log = back.at(44)
	got = WhyCard(back.g, m, log, Entry{Node: "notready-n1", Tick: -1}, nil)
	if got.Lines[0] != "node-1 NotReady (50 s) went off at tick 43, because node-1 online went on" {
		t.Error(got.Lines[0])
	}
}

func TestCardInWords(t *testing.T) {
	r := preset(t, "services", 16, map[int][]tick.Wish{0: {owner("pg-up", false)}})
	m, log := r.at(16)
	card := WhyCard(r.g, m, log, Entry{Subject: "auth-down"}, nil)
	eq(t, card.Lines, []string{
		"#auth-down waits at notified: chat and the bridge (10 s) since tick 11, until fleet up is on again",
		"fleet up went off at tick 3, because auth down (logins fail) went on",
		"auth down (logins fail) went on at tick 2, because database up went off",
		"database up went off at tick 1: you switched it",
	})
	eq(t, card.Links, []string{"sent>responder", "ac-down~fleet", "pg-up~ac-down"})
	// A Theme's words come first.
	w := WhyCard(r.g, m, log, Entry{Subject: "auth-down"}, map[string]string{"pg-up": "the database"})
	if w.Lines[3] != "the database went off at tick 1: you switched it" {
		t.Error(w.Lines[3])
	}
}

func TestCardFleetLoop(t *testing.T) {
	r := preset(t, "fleet-loop", 13, map[int][]tick.Wish{
		0:  {{Target: "issue", Actor: "session", Key: ks("101")}},
		11: {{Target: "fix", Actor: "you"}},
	})
	m, log := r.at(13)
	l := WhyCard(r.g, m, log, Entry{Subject: "101"}, nil).Lines
	if l[0] != "#101 is on the way from PR open to sent back to fix since tick 13: let through because verdict FIX was on; an earlier way was shut because green and OK was off" {
		t.Error(l[0])
	}
	if l[1] != "verdict FIX went on at tick 12: you (the reviewer) pressed it" {
		t.Error(l[1])
	}
	// An owner ref is a switch only on a state; on a press it is a press.
	asOwner := slices.Clone(log)
	for i, e := range asOwner {
		if e.T == "claim" {
			e.Refs = slices.Clone(e.Refs)
			for j := range e.Refs {
				if e.Refs[j].Node == "you" {
					e.Refs[j].Node = tick.Owner
				}
			}
			asOwner[i] = e
		}
	}
	if got := WhyCard(r.g, m, asOwner, Entry{Subject: "101"}, nil).Lines[1]; got != "verdict FIX went on at tick 12: you pressed it" {
		t.Error(got)
	}
	// No ids, no "not x", no "@tick".
	for _, s := range l {
		if strings.Contains(s, "canMerge") || strings.Contains(s, "not ") || strings.Contains(s, "@") {
			t.Errorf("raw text in %q", s)
		}
	}
}

func TestRestsAndStuck(t *testing.T) {
	// A flow leaves b, but only for the items of another source (R11): #1 has no way out and rests, as a pinned pod.
	one, err := os.ReadFile("../../presets/one-item.json")
	if err != nil {
		t.Fatal(err)
	}
	src2 := strings.Replace(string(one), "\"nodes\":[", "\"nodes\":[{\"behaviour\":\"press\",\"form\":\"Thing\",\"id\":\"elsewhere\",\"label\":\"elsewhere\",\"x\":0,\"z\":0},", 1)
	pinned := play(t, []byte(strings.Replace(src2, `"id":"b>done","kind":"flow"`, `"from":"elsewhere","id":"b>done","kind":"flow"`, 1)),
		4, map[int][]tick.Wish{0: {{Target: "src", Actor: "you"}}})
	if got := pinned.line(4, "1"); got != "#1 rests at b since tick 3" {
		t.Error(got)
	}
	// No flow leaves b at all: b is where #1 stays.
	end := play(t, []byte(strings.Replace(string(one), `,{"a":"b","b":"done","id":"b>done","kind":"flow"}`, ``, 1)),
		4, map[int][]tick.Wish{0: {{Target: "src", Actor: "you"}}})
	if got := end.line(4, "1"); got != "#1 rests at b since tick 3" {
		t.Error(got)
	}
}

func TestLadderWhy(t *testing.T) {
	// ladder 2: #1 rests at B until the gate opens.
	r := preset(t, "ladder-2", 6, map[int][]tick.Wish{0: {owner("start")}, 4: {owner("gate", true)}})
	if got := r.line(3, "1"); got != "#1 rests at B since tick 2, until gate open is on" {
		t.Error(got)
	}
	// ladder 14: pods on a ready machine no flow leaves rest there; once the way in is shut, they are stuck.
	r = preset(t, "ladder-14", 6, map[int][]tick.Wish{0: {owner("up1", false)}})
	if got := r.line(6, "web"); got != "#web is on the way from Pending to machine-2 since tick 6: let through because machine-2 online was on; an earlier way was shut because machine-1 online was off" {
		t.Error(got)
	}
	r = preset(t, "ladder-14", 8, map[int][]tick.Wish{0: {owner("up1", false)}})
	if got := r.line(8, "web"); got != "#web rests at machine-2 since tick 7" {
		t.Error(got)
	}
	r = preset(t, "ladder-14", 15, map[int][]tick.Wish{0: {owner("up1", false)}, 9: {owner("up2", false)}})
	if got := r.line(15, "web"); got != "#web is stuck at machine-2 since tick 7: no way out" {
		t.Error(got)
	}
	// ladder 13: a plain term on a When of one NOT link reads as its input going off, and the card says why it let through.
	r = preset(t, "ladder-13", 7, map[int][]tick.Wish{1: {owner("up1", false)}})
	for tk, want := range map[int]string{
		1: "#web rests at machine-1 since tick 0, until machine-1 online goes off",
		// While machine-1 counts toward not ready, its facts disagree: the term keeps its own words.
		3: "#web rests at machine-1 since tick 0, until machine-1 not ready is on",
		// The term opened this tick: the card says it as the line does.
		5: "#web waits at machine-1 since tick 0, may leave next tick: machine-1 online went off",
		6: "#web is on the way from machine-1 to Pending since tick 6: let through because machine-1 online was off",
	} {
		if got := r.line(tk, "web"); got != want {
			t.Errorf("tick %d: %s", tk, got)
		}
	}
	// a NOT term on that When reads as its input while their facts agree.
	r = preset(t, "ladder-13", 11, map[int][]tick.Wish{1: {owner("up1", false)}, 9: {owner("up1", true)}})
	if got := r.line(7, "web"); got != "#web waits at Pending since tick 7, until machine-1 online is on again" {
		t.Error(got)
	}
}

func TestClusterWhy(t *testing.T) {
	// cluster story 01, tick 43: the card agrees with the line once the NOT term has stopped.
	var s struct {
		Presses []struct {
			At     int    `json:"at"`
			Target string `json:"target"`
			Actor  string `json:"actor"`
			Set    *bool  `json:"set"`
		} `json:"presses"`
	}
	b, _ := os.ReadFile("../../scenarios/cluster/01-node-1-down.json")
	if err := json.Unmarshal(b, &s); err != nil {
		t.Fatal(err)
	}
	at := map[int][]tick.Wish{}
	for _, p := range s.Presses {
		at[p.At] = append(at[p.At], tick.Wish{Target: p.Target, Actor: p.Actor, Set: p.Set})
	}
	r := preset(t, "cluster", 43, at)
	if got := r.line(43, "prometheus-0"); got != "#prometheus-0 waits at pinned pod stuck Terminating on node-1 since tick 39, may leave next tick: node-1 NotReady (50 s) stopped" {
		t.Error(got)
	}
	// quorum lost: the pods on a machine still ready rest, the ones on a machine down wait.
	r = preset(t, "cluster", 8, map[int][]tick.Wish{0: {owner("up-n1", false), owner("up-n2", false)}})
	if got := r.line(8, "bridge"); !strings.HasPrefix(got, "#bridge rests at node-3 since tick 0") {
		t.Error(got)
	}
	if got := r.line(8, "auth"); !strings.HasPrefix(got, "#auth waits at node-2 since tick 0") {
		t.Error(got)
	}
}

// world builds a v5 world from nodes ("form/behaviour id extra-json") and links ("kind a b extra-json").
func world(nodes []string, links []string) []byte {
	var ns, ls []string
	for _, n := range nodes {
		f := strings.SplitN(n, " ", 3)
		form, beh, _ := strings.Cut(f[0], "/")
		s := "{"
		if beh != "" {
			s += "\"behaviour\":\"" + beh + "\","
		}
		s += "\"form\":\"" + form + "\",\"id\":\"" + f[1] + "\",\"label\":\"" + f[1] + "\""
		if len(f) > 2 {
			s += "," + f[2]
		}
		ns = append(ns, s+",\"x\":0,\"z\":0}")
	}
	for _, l := range links {
		f := strings.SplitN(l, " ", 4)
		sep := map[string]string{"cause": "~", "flow": ">", "wish": "!"}[f[0]]
		s := "{\"a\":\"" + f[1] + "\",\"b\":\"" + f[2] + "\",\"id\":\"" + f[1] + sep + f[2] + "\",\"kind\":\"" + f[0] + "\""
		if len(f) > 3 {
			s += "," + f[3]
		}
		ls = append(ls, s+"}")
	}
	return []byte("{\"claims\":[],\"fell\":[],\"items\":[],\"links\":[" + strings.Join(ls, ",") + "],\"mem\":{},\"nodes\":[" +
		strings.Join(ns, ",") + "],\"seq\":0,\"tick\":0,\"tickSeconds\":1,\"v\":5}")
}

func TestClaimChainForges(t *testing.T) {
	w := world([]string{"Thing/state forge1", "Thing/state forge2", "When/any harmed"},
		[]string{"cause forge1 harmed", "cause forge2 harmed"})
	r := play(t, w, 3, map[int][]tick.Wish{0: {owner("forge1", true), owner("forge2", true)}})
	m, log := r.at(3)
	steps := ClaimChain(r.g, m, log, Entry{Node: "harmed", Tick: -1})
	eq(t, lines(steps), []string{"harmed on at 2 by forge1, forge2", "forge1 on at 1 by owner", "forge2 on at 1 by owner"})
	// A world node read with an item key finds the world claim (the key is dropped).
	keyed := ClaimChain(r.g, m, log, Entry{Node: "harmed", Key: "x@1", Tick: -1})
	eq(t, lines(keyed), lines(steps))
	card := WhyCard(r.g, m, log, Entry{Node: "harmed", Tick: -1}, map[string]string{"forge1": "the north forge"})
	eq(t, card.Lines, []string{
		"harmed went on at tick 2, because of the north forge and forge2",
		"the north forge went on at tick 1: you switched it",
		"forge2 went on at tick 1: you switched it",
	})
	eq(t, card.Links, []string{"forge1~harmed", "forge2~harmed"})
	// why B is NOT harmed: the never-on branch, its inputs off.
	r = play(t, w, 2, nil)
	m, log = r.at(2)
	steps = ClaimChain(r.g, m, log, Entry{Node: "harmed", Tick: -1})
	eq(t, lines(steps), []string{"harmed never on: forge1, forge2 off", "forge1 never on", "forge2 never on"})
	if !steps[0].Never || len(steps[0].Missing) != 2 {
		t.Errorf("never step: %+v", steps[0])
	}
}

func TestCanNeverLeave(t *testing.T) {
	never := func(r *run, tk int, subject string) bool {
		return strings.HasSuffix(r.line(tk, subject), "; it can never leave")
	}
	// An item behind its own latched !d can never leave once its timer ran.
	latch := world([]string{"Thing you", "Thing/press src", "Thing a \"params\":{\"delay\":2}", "Thing/state d", "Thing out \"outcome\":\"win\""},
		[]string{"wish you src", "flow src a", "cause a d", "flow a out \"when\":[\"!d\"]"})
	x := map[int][]tick.Wish{0: {{Target: "src", Actor: "you", Key: ks("x")}}}
	if r := play(t, latch, 2, x); never(r, 2, "x") {
		t.Error("its timer runs")
	}
	r := play(t, latch, 5, x)
	if got := r.line(5, "x"); got != "#x waits at a since tick 2, until d stops; it can never leave" {
		t.Error(got)
	}
	// room ever: p fills b (capacity 1); q waits at src for room in b.
	full := func(drain bool, guard string) *run {
		links := []string{"wish you src", "flow src b"}
		if drain {
			links = append(links, "flow b c \"when\":[\""+guard+"\"]")
		}
		w := world([]string{"Thing you", "Thing/press src", "Store/queue b \"params\":{\"capacity\":1}", "Thing c \"outcome\":\"win\"", "Thing/state g", "When/any dead"}, links)
		press := func(k string) []tick.Wish { return []tick.Wish{{Target: "src", Actor: "you", Key: ks(k)}} }
		return play(t, w, 3, map[int][]tick.Wish{0: press("p"), 1: press("q")})
	}
	if r := full(false, ""); !never(r, 3, "q") {
		t.Error("a full place that never drains")
	}
	// b drains through dead (an any with no input: it can never go on). An out-flow is not a drain on its own.
	if r := full(true, "dead"); !never(r, 3, "q") || !never(r, 3, "p") {
		t.Error("a drain through a guard that can never open")
	}
	// b drains through g, a world state the owner may switch: it could open, so q and p could leave.
	if r := full(true, "g"); never(r, 3, "q") || never(r, 3, "p") {
		t.Error("a drain through a guard that could open")
	}
}

// A never-switched ring of two claims ends, however late the tick: the walk marks each node(key) once.
func TestClaimChainRing(t *testing.T) {
	w := world([]string{"Thing/state a", "Thing/state b"}, []string{"cause a b", "cause b a"})
	r := play(t, w, 3, nil)
	m, log := r.at(3)
	m.Tick = 10000
	steps := ClaimChain(r.g, m, log, Entry{Node: "a", Tick: -1})
	if len(steps) != 2 || !steps[0].Never || !steps[1].Never {
		t.Errorf("ring: %v", lines(steps))
	}
}

// story plays a scenario file's presses for ticks ticks.
func story(t *testing.T, path string, ticks int) *run {
	t.Helper()
	var s struct {
		Preset  string `json:"preset"`
		Presses []struct {
			At     int     `json:"at"`
			Target string  `json:"target"`
			Actor  string  `json:"actor"`
			Key    *string `json:"key"`
			Set    *bool   `json:"set"`
		} `json:"presses"`
	}
	b, err := os.ReadFile("../../scenarios/" + path + ".json")
	if err == nil {
		err = json.Unmarshal(b, &s)
	}
	if err != nil {
		t.Fatal(err)
	}
	at := map[int][]tick.Wish{}
	for _, p := range s.Presses {
		at[p.At] = append(at[p.At], tick.Wish{Target: p.Target, Actor: p.Actor, Key: p.Key, Set: p.Set})
	}
	return preset(t, s.Preset, ticks, at)
}

// view is the view at tick tk.
func (r *run) view(tk int) View { m, log := r.at(tk); return Present(r.g, m, log, Opts{}) }

func (v View) detail(id string) string {
	for _, n := range v.Nodes {
		if n.ID == id {
			return n.Detail
		}
	}
	return "?"
}

// The tick a term opens (present.test.ts "the tick a term opens"): the card, the status and the node's detail agree.
func TestTermOpensCards(t *testing.T) {
	// ladder 13 at 11: machine-1 is back on, so never "until machine-1 online is on again" while it is on.
	r := preset(t, "ladder-13", 11, map[int][]tick.Wish{1: {owner("up1", false)}, 9: {owner("up1", true)}})
	v := r.view(11)
	if want := "#db may leave Pending next tick: machine-1 online is on again; #web may leave Pending next tick: machine-1 online is on again"; v.Status != want {
		t.Error(v.Status)
	}
	if got := r.line(11, "web"); got != "#web waits at Pending since tick 7, may leave next tick: machine-1 online is on again" {
		t.Error(got)
	}
	if got := v.detail("pending"); got != "waiting #db #web, may leave next tick: machine-1 online is on again" {
		t.Error(got)
	}
	// fleet-loop 06 at 16: a card with two ways names only the term that opened, and its claim line agrees.
	r = story(t, "fleet-loop/06-fix-at-15", 16)
	if got := r.view(16).Status; !strings.Contains(got, "#101 may leave PR open next tick: verdict FIX is on") {
		t.Error(got)
	}
	m, log := r.at(16)
	eq(t, WhyCard(r.g, m, log, Entry{Subject: "101"}, nil).Lines, []string{
		"#101 waits at PR open since tick 11, may leave next tick: verdict FIX is on",
		"verdict FIX went on at tick 16: you (the reviewer) pressed it",
	})
	// ladder 18 at 16: machine-2 went off but the flow also needs quorum, so no one may leave next tick.
	r = story(t, "ladder/18-quorum", 16)
	if got := r.view(16).Status; got != "#db waits at machine-2 until quorum: 2 of 3 online is on again; #web waits at machine-2 until quorum: 2 of 3 online is on again" {
		t.Error(got)
	}
	if got := r.line(16, "web"); got != "#web waits at machine-2 since tick 8, until quorum: 2 of 3 online is on again" {
		t.Error(got)
	}
	if got := r.view(16).detail("m2"); got != "waiting #db #web, 2 of 2, until quorum: 2 of 3 online is on again" {
		t.Error(got)
	}
	// ladder 25 at 13: an open term never says next tick while the item has its own timer to run.
	r = story(t, "ladder/25-responder", 13)
	if got := r.view(13).Status; got != "#app-down in responder (1 of 3)" {
		t.Error(got)
	}
	if got := r.line(13, "app-down"); got != "#app-down waits at responder since tick 13, until tick 16" {
		t.Error(got)
	}
	if got := r.view(13).detail("responder"); got != "waiting #app-down, 1 of 3" {
		t.Error(got)
	}
}

// A node with no label is named by its id (present.ts labelIn). tick.Check demands a label, so the label is
// dropped from a loaded graph.
func TestLabelFallsBackToId(t *testing.T) {
	r := play(t, world([]string{"Thing/state a", "Thing/state b"}, []string{"cause a b"}), 3, map[int][]tick.Wish{0: {owner("a", true)}})
	var ns []graph.Node
	for _, n := range r.g.Nodes() {
		attrs := map[string]string{}
		for k, v := range n.Attrs {
			if n.ID != "a" || k != tick.AttrLabel {
				attrs[k] = v
			}
		}
		n.Attrs = attrs
		ns = append(ns, n)
	}
	g, err := graph.New(tick.Schema, ns, r.g.Edges())
	if err != nil {
		t.Fatal(err)
	}
	m, log := r.at(3)
	eq(t, WhyCard(g, m, log, Entry{Node: "b", Tick: -1}, nil).Lines, []string{"b went on at tick 2, because of a", "a went on at tick 1: you switched it"})
}
