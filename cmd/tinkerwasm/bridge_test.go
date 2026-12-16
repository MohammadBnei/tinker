package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// wire writes a json.Unmarshal-into-any value as the In wire (the TS writer's twin).
func wire(b []byte, v any) []byte {
	str := func(s string) {
		b = append(binary.LittleEndian.AppendUint32(b, uint32(len(s))), s...)
	}
	switch x := v.(type) {
	case nil:
		b = append(b, 0)
	case bool:
		b = append(b, map[bool]byte{false: 1, true: 2}[x])
	case float64:
		b = binary.LittleEndian.AppendUint64(append(b, 3), math.Float64bits(x))
	case string:
		b = append(b, 4)
		str(x)
	case []any:
		b = binary.LittleEndian.AppendUint32(append(b, 5), uint32(len(x)))
		for _, e := range x {
			b = wire(b, e)
		}
	case map[string]any:
		b = binary.LittleEndian.AppendUint32(append(b, 6), uint32(len(x)))
		for k, e := range x {
			str(k)
			b = wire(b, e)
		}
	}
	return b
}

func fromJSON(t *testing.T, s string) any {
	t.Helper()
	var v any
	if err := json.Unmarshal([]byte(s), &v); err != nil {
		t.Fatal(err)
	}
	return v
}

// do puts v in In, runs the job and returns its code and Out.
func do(b *bridge, job func() ([]byte, error), v any) (int32, string) {
	in := wire(nil, v)
	copy(b.inBuf(len(in)), in)
	code := b.call(job)
	return code, string(b.out)
}

func TestWireIsUnmarshal(t *testing.T) {
	v := fromJSON(t, `{"a":[1.5,-2,true,false,null,"é\n"],"b":{},"c":"","d":[]}`)
	got, err := readWire(wire(nil, v))
	if err != nil || !reflect.DeepEqual(got, v) {
		t.Fatalf("got %v, %v", got, err)
	}
}

func TestWireRefuses(t *testing.T) {
	good := wire(nil, fromJSON(t, `{"k":["x",1]}`))
	bad := [][]byte{
		nil, {9}, good[:len(good)-1], append(slices.Clone(good), 0), // empty, unknown tag, short, trailing
		{5, 255, 255, 255, 255},     // a count past the input
		{4, 2, 0, 0, 0, 0xff, 0xfe}, // not UTF-8
		append([]byte{3}, binary.LittleEndian.AppendUint64(nil, math.Float64bits(math.NaN()))...),
		append(bytes.Repeat([]byte{5, 1, 0, 0, 0}, maxDepth+2), 0),
	}
	for i, b := range bad {
		if _, err := readWire(b); err == nil {
			t.Errorf("bad %d accepted", i)
		}
	}
}

func TestPresets(t *testing.T) {
	files, _ := filepath.Glob("../../presets/*.json")
	if len(files) < 30 {
		t.Fatalf("%d presets", len(files))
	}
	for _, f := range files {
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		b := &bridge{}
		if code, out := do(b, b.load, fromJSON(t, string(src))); code != 0 || out != string(src) {
			t.Fatalf("%s: load %d %.200s", f, code, out)
		}
		if _, out := do(b, b.world, nil); out != string(src) {
			t.Fatalf("%s: world differs", f)
		}
		for range 3 {
			if code, out := do(b, b.step, []any{}); code != 0 || !strings.HasPrefix(out, "[") {
				t.Fatalf("%s: step %d %s", f, code, out)
			}
		}
		if code, out := do(b, b.view, nil); code != 0 || !strings.HasPrefix(out, "{") {
			t.Fatalf("%s: view %d %.200s", f, code, out)
		}
		if code, out := do(b, b.why, fromJSON(t, `{"node":"nope"}`)); code != 0 {
			t.Fatalf("%s: why %d %s", f, code, out)
		}
		if code, out := do(b, b.reset, nil); code != 0 || out != string(src) {
			t.Fatalf("%s: reset %d", f, code)
		}
	}
}

func TestStepAndRefusals(t *testing.T) {
	b := &bridge{}
	if code, out := do(b, b.view, nil); code != 1 || out != "no world loaded" {
		t.Fatalf("no world: %d %s", code, out)
	}
	src, _ := os.ReadFile("../../presets/one-item.json")
	do(b, b.load, fromJSON(t, string(src)))
	code, out := do(b, b.step, fromJSON(t, `[{"target":"src","actor":"you"}]`))
	if code != 0 || !strings.Contains(out, "spawned") {
		t.Fatalf("press: %d %s", code, out)
	}
	for _, w := range []string{`[{"target":5}]`, `[{"target":"src","key":1}]`, `[{"target":"src","set":"on"}]`, `{}`, `[1]`} {
		if code, _ := do(b, b.step, fromJSON(t, w)); code != 1 {
			t.Errorf("%s: code %d", w, code)
		}
	}
	if code, out := do(b, b.load, fromJSON(t, `{"v":5,"nodes":[{"id":1}]}`)); code != 1 || out == "" {
		t.Fatalf("bad world: %d %q", code, out)
	}
	if code, _ := do(b, b.world, nil); code != 0 { // a refused load leaves the loaded world
		t.Fatal("world lost")
	}
	if code, _ := do(b, b.setWords, fromJSON(t, `{"a":1}`)); code != 1 {
		t.Fatal("words: a number was taken as text")
	}
	for _, tk := range []string{`"x"`, `1.5`, `-1`, `3000000000`} {
		if code, _ := do(b, b.why, fromJSON(t, `{"node":"src","tick":`+tk+`}`)); code != 1 {
			t.Errorf("why: tick %s was taken", tk)
		}
	}
	if code, _ := do(b, b.why, fromJSON(t, `{"node":"src","tick":0}`)); code != 0 {
		t.Error("why: tick 0 refused")
	}
}

func TestLines(t *testing.T) {
	b := &bridge{}
	if code, out := do(b, b.lines, nil); code != 1 || out != "no world loaded" {
		t.Fatalf("no world: %d %s", code, out)
	}
	src, _ := os.ReadFile("../../presets/one-item.json")
	do(b, b.load, fromJSON(t, string(src)))
	if code, out := do(b, b.step, fromJSON(t, `[{"target":"src","actor":"you"}]`)); code != 0 {
		t.Fatalf("press: %d %s", code, out)
	}
	if code, out := do(b, b.lines, nil); code != 0 || !strings.HasPrefix(out, `["1 `) {
		t.Fatalf("lines: %d %s", code, out)
	}
	do(b, b.reset, nil)
	if code, out := do(b, b.lines, nil); code != 0 || out != "[]" {
		t.Fatalf("lines after reset: %d %s", code, out)
	}
}

func TestStepSwitch(t *testing.T) {
	b := &bridge{}
	src, _ := os.ReadFile("../../presets/ladder-7.json")
	do(b, b.load, fromJSON(t, string(src)))
	for _, on := range []string{"true", "false"} {
		_, ev := do(b, b.step, fromJSON(t, `[{"target":"switch","actor":"owner","set":`+on+`}]`))
		if !strings.Contains(ev, `"t":"claim"`) || !strings.Contains(ev, `"on":`+on) {
			t.Fatalf("set:%s: %s", on, ev)
		}
	}
}
