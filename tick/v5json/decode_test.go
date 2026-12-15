package v5json

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

type rec = map[string]any

func as[T any](v any) T {
	x, ok := v.(T)
	if !ok {
		panic(fmt.Sprintf("%v is not %T", v, x))
	}
	return x
}

func presetFiles(t *testing.T) []string {
	fs, err := filepath.Glob("../../presets/*.json")
	if err != nil || len(fs) != 36 {
		t.Fatalf("want 36 presets, got %d (%v)", len(fs), err)
	}
	return fs
}

// Every preset decodes, loads, and exports as its exact file bytes.
func TestPresetsRoundTrip(t *testing.T) {
	for _, f := range presetFiles(t) {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		g, m, err := Load(b)
		if err != nil {
			t.Errorf("%s: %v", f, err)
			continue
		}
		if got := tick.ExportV5(g, m); !bytes.Equal(got, b) {
			i := 0
			for i < len(got) && i < len(b) && got[i] == b[i] {
				i++
			}
			t.Errorf("%s: export differs at byte %d: got %.80q want %.80q", f, i, got[i:], b[i:])
		}
	}
}

func codes(err error) map[string]bool {
	out := map[string]bool{}
	var walk func(error)
	walk = func(e error) {
		if j, ok := e.(interface{ Unwrap() []error }); ok {
			for _, x := range j.Unwrap() {
				walk(x)
			}
			return
		}
		var f *graph.Fault
		if errors.As(e, &f) {
			out[f.Code] = true
		}
	}
	if err != nil {
		walk(err)
	}
	return out
}

func list(v any) []any { return as[[]any](v) }

func find(w rec, field, id string) rec {
	for _, x := range list(w[field]) {
		if as[rec](x)["id"] == id {
			return as[rec](x)
		}
	}
	panic(id)
}

func params(r rec) rec { return as[rec](r["params"]) }

// load decodes a preset, edits it as the TS test does and loads it.
func loadEdited(t *testing.T, preset string, edit func(w rec)) error {
	b, err := os.ReadFile("../../presets/" + preset + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var w rec
	if err := json.Unmarshal(b, &w); err != nil {
		t.Fatal(err)
	}
	edit(w)
	b, err = json.Marshal(w)
	if err != nil {
		t.Fatal(err)
	}
	_, _, err = Load(b)
	return err
}

// The cases of world.test.ts "parseWorld refuses" (same name, same edit), each by the fault code that now catches it.
// "owner as a state" adds a bare owner state to services, as cluster's owner has wish links graph refuses first.
func TestRefusalTable(t *testing.T) {
	push := func(w rec, field string, x rec) { w[field] = append(list(w[field]), x) }
	cases := []struct {
		what, preset, code string
		edit               func(w rec)
	}{
		{"an old version", "cluster", CodeDecode, func(w rec) { w["v"] = 4 }},
		{"a tick of 0 seconds", "cluster", tick.CodeMarking, func(w rec) { w["tickSeconds"] = 0 }},
		{"fell that is not a list", "cluster", CodeDecode, func(w rec) { w["fell"] = rec{} }},
		{"owner as a state", "services", tick.CodeOwner, func(w rec) {
			push(w, "nodes", rec{"id": "owner", "form": "Thing", "behaviour": "state", "label": "owner", "x": 0, "z": 0})
		}},
		{"the none behaviour", "services", CodeDecode, func(w rec) { find(w, "nodes", "llm")["behaviour"] = "none" }},
		{"a delay over an hour", "cluster", tick.CodeParam, func(w rec) { params(find(w, "nodes", "evict-n1"))["delay"] = 361 }},
		{"an unknown route", "cluster", tick.CodeRoute, func(w rec) { find(w, "nodes", "pending")["route"] = "round-robin" }},
		{"a route on a When", "cluster", graph.CodeAttr, func(w rec) { find(w, "nodes", "quorum")["route"] = "first-fit" }},
		{"k over the inputs", "cluster", tick.CodeK, func(w rec) { params(find(w, "nodes", "quorum"))["k"] = 4 }},
		{"a delay on an outcome", "services", tick.CodeOutcome, func(w rec) { find(w, "nodes", "resolved")["params"] = rec{"delay": 1} }},
		{"a delay on a state", "services", graph.CodeAttr, func(w rec) { find(w, "nodes", "pg-up")["params"] = rec{"delay": 1} }},
		{"not into a wait from a place", "fleet-loop", tick.CodeNot, func(w rec) { find(w, "links", "pr~ci")["not"] = true }},
		{"a guard term on a place", "cluster", tick.CodeWhen, func(w rec) { find(w, "links", "pending>node:node-1")["when"] = []any{"!pending"} }},
		{"from naming a place", "cluster", tick.CodeFrom, func(w rec) { find(w, "links", "node:node-1>pending")["from"] = "pending" }},
		{"a flow into a source", "cluster", graph.CodeDomain, func(w rec) {
			push(w, "links", rec{"id": "pending>src-pod", "kind": "flow", "a": "pending", "b": "src-pod"})
		}},
		{"a cause out of a pass-through place", "services", tick.CodeRest, func(w rec) {
			delete(find(w, "nodes", "sent"), "params")
			delete(find(w, "links", "sent>responder"), "when")
		}},
		{"a cause into a source from an item node", "services", tick.CodeCauseTo, func(w rec) {
			push(w, "links", rec{"id": "sent~src-watchdog", "kind": "cause", "a": "sent", "b": "src-watchdog"})
		}},
		{"a cause-fed source with no subject", "services", tick.CodeSubject, func(w rec) { delete(find(w, "nodes", "src-page"), "subject") }},
		{"a subject on a wish-fed source", "fleet-loop", tick.CodeSubject, func(w rec) { find(w, "nodes", "issue")["subject"] = "x" }},
		{"a wish to a cause-fed source", "services", tick.CodeFeed, func(w rec) {
			push(w, "nodes", rec{"id": "owner", "form": "Thing", "label": "owner", "x": 0, "z": 0})
			push(w, "links", rec{"id": "owner!src-page", "kind": "wish", "a": "owner", "b": "src-page"})
		}},
		{"authority on a source", "fleet-loop", tick.CodeAuthority, func(w rec) { find(w, "links", "session!issue")["authority"] = "pr" }},
		{"a prompt nobody gates on", "fleet-loop", tick.CodePrompt, func(w rec) { find(w, "nodes", "core")["prompt"] = "go" }},
		{"an item without its source", "cluster", tick.CodeItem, func(w rec) { delete(as[rec](list(w["items"])[0]), "from") }},
		{"an item in transit with no arrive", "cluster", tick.CodeItem, func(w rec) { as[rec](list(w["items"])[0])["at"] = "pending>node:node-1" }},
		{"a timer past the delay", "services", tick.CodeItem, func(w rec) {
			push(w, "items", rec{"subject": "watchdog", "version": 1, "at": "sent", "since": 0, "from": "src-watchdog", "waitUntil": 2})
		}},
		{"a world claim with a key", "cluster", tick.CodeClaim, func(w rec) { as[rec](list(w["claims"])[0])["key"] = "game@1" }},
		{"a claim on a place", "cluster", tick.CodeClaim, func(w rec) { push(w, "claims", rec{"node": "pending", "key": "game@1", "since": 0}) }},
		{"fell naming a place", "cluster", tick.CodeFell, func(w rec) { w["fell"] = append(list(w["fell"]), "pending|game@1") }},
		{"a zero in mem", "cluster", tick.CodeMem, func(w rec) { as[rec](w["mem"])["third|101"] = 0 }},
		// v5json's own
		{"a link id that is not derived", "cluster", CodeDecode, func(w rec) { find(w, "links", "pending>node:node-1")["id"] = "free" }},
		{"bump false", "cluster", CodeDecode, func(w rec) { find(w, "links", "node:node-1>pending")["bump"] = false }},
		{"a half integer param", "cluster", CodeDecode, func(w rec) { params(find(w, "nodes", "evict-n1"))["delay"] = 1.5 }},
		{"a waitUntil of 0", "services", CodeDecode, func(w rec) {
			push(w, "items", rec{"subject": "watchdog", "version": 1, "at": "sent", "since": 0, "from": "src-watchdog", "waitUntil": 0})
		}},
		{"a missing array", "cluster", CodeDecode, func(w rec) { delete(w, "claims") }},
		{"null params", "cluster", CodeDecode, func(w rec) { find(w, "nodes", "evict-n1")["params"] = nil }},
		{"null outcome", "services", CodeDecode, func(w rec) { find(w, "nodes", "resolved")["outcome"] = nil }},
		{"null behaviour", "services", CodeDecode, func(w rec) { find(w, "nodes", "llm")["behaviour"] = nil }},
		{"an empty behaviour", "services", CodeDecode, func(w rec) { find(w, "nodes", "llm")["behaviour"] = "" }},
		{"null when", "cluster", CodeDecode, func(w rec) { find(w, "links", "pending>node:node-1")["when"] = nil }},
		{"null from", "cluster", CodeDecode, func(w rec) { find(w, "links", "node:node-1>pending")["from"] = nil }},
		{"null authority", "fleet-loop", CodeDecode, func(w rec) { find(w, "links", "session!issue")["authority"] = nil }},
		{"null ending", "cluster", CodeDecode, func(w rec) { as[rec](list(w["items"])[0])["ending"] = nil }},
		{"null arrive", "cluster", CodeDecode, func(w rec) { as[rec](list(w["items"])[0])["arrive"] = nil }},
		{"a wrong-case node field", "cluster", CodeDecode, func(w rec) {
			n := find(w, "nodes", "pending")
			n["Label"] = n["label"]
			delete(n, "label")
		}},
		{"a wrong-case link field", "cluster", CodeDecode, func(w rec) { find(w, "links", "pending>node:node-1")["ID"] = "x" }},
		{"a string for a number", "cluster", CodeDecode, func(w rec) { as[rec](list(w["items"])[0])["arrive"] = "2" }},
		{"a string for a param", "cluster", CodeDecode, func(w rec) { params(find(w, "nodes", "evict-n1"))["delay"] = "1" }},
		{"a number for a string", "cluster", CodeDecode, func(w rec) { find(w, "nodes", "pending")["label"] = 1 }},
		{"an object for an array", "cluster", CodeDecode, func(w rec) { w["items"] = rec{} }},
		{"an array for an object", "cluster", CodeDecode, func(w rec) { find(w, "nodes", "evict-n1")["params"] = []any{} }},
		{"a number for a bool", "cluster", CodeDecode, func(w rec) { find(w, "links", "node:node-1>pending")["bump"] = 1 }},
		{"a number in when", "cluster", CodeDecode, func(w rec) { find(w, "links", "pending>node:node-1")["when"] = []any{1} }},
		{"a node that is not an object", "cluster", CodeDecode, func(w rec) { w["nodes"] = append(list(w["nodes"]), "x") }},
		{"a wrong-case top field", "cluster", CodeDecode, func(w rec) { w["Nodes"] = w["nodes"]; delete(w, "nodes") }},
	}
	for _, c := range cases {
		err := loadEdited(t, c.preset, c.edit)
		if !codes(err)[c.code] {
			t.Errorf("%s: want fault %q, got %v", c.what, c.code, err)
		}
	}
}

// Decode faults sit at the field that is wrong, once.
func TestDecodeFaultPlaces(t *testing.T) {
	n := -1
	cases := []struct {
		what, at string
		edit     func(w rec)
	}{
		{"a node that is not an object", "", func(w rec) { n = len(list(w["nodes"])); w["nodes"] = append(list(w["nodes"]), "x") }},
		{"a string for v", "v", func(w rec) { w["v"] = "5" }},
		{"a string for fell", "fell", func(w rec) { w["fell"] = "x" }},
		{"a string for tick", "tick", func(w rec) { w["tick"] = "0" }},
		{"a bad link id", "links[0].id", func(w rec) { as[rec](list(w["links"])[0])["id"] = "free" }},
	}
	for _, c := range cases {
		var at []string
		err := loadEdited(t, "cluster", c.edit)
		var walk func(error)
		walk = func(e error) {
			if j, ok := e.(interface{ Unwrap() []error }); ok {
				for _, x := range j.Unwrap() {
					walk(x)
				}
			} else if f := (*graph.Fault)(nil); errors.As(e, &f) {
				at = append(at, f.At)
			}
		}
		walk(err)
		want := c.at
		if want == "" {
			want = "nodes[" + strconv.Itoa(n) + "]"
		}
		if len(at) != 1 || at[0] != want {
			t.Errorf("%s: want one fault at %q, got %v", c.what, want, at)
		}
	}
}

// world.test.ts "a node id may hold : . _ - and nothing the event lines use".
func TestIDCharset(t *testing.T) {
	rename := func(id string) func(w rec) {
		return func(w rec) {
			find(w, "nodes", "null")["id"] = id
			l := find(w, "links", "app:alertmanager>null")
			l["b"], l["id"] = id, "app:alertmanager>"+id
		}
	}
	if err := loadEdited(t, "services", rename("ext:null_1.a-b")); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"a b", "a>b", "a(b", "a@b", "-a"} {
		if err := loadEdited(t, "services", rename(bad)); !codes(err)[tick.CodeID] {
			t.Errorf("%q: want an id fault, got %v", bad, err)
		}
	}
}

// params:{} and when:[] are normalized away: the world loads and exports without them.
func TestNormalizes(t *testing.T) {
	b, _ := os.ReadFile("../../presets/cluster.json")
	var w rec
	_ = json.Unmarshal(b, &w)
	find(w, "nodes", "up-n1")["params"] = rec{}
	find(w, "links", "node:node-1>pending")["when"] = []any{}
	b, err := json.Marshal(w)
	if err != nil {
		t.Fatal(err)
	}
	g, m, err := Load(b)
	if err != nil {
		t.Fatal(err)
	}
	if s := string(tick.ExportV5(g, m)); strings.Contains(s, `"params":{}`) || strings.Contains(s, `"when":[]`) {
		t.Fatalf("not normalized: %s", s)
	}
}
