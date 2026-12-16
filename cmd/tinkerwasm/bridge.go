// tinkerwasm is the tick core as a TinyGo module, the bridge a page calls (the ukubi-game physwasm pattern): In is a
// tagged binary value (wire.go) decoded as json.Unmarshal into any would, then tick/v5doc; Out is the canonical JSON
// the core already writes (ExportV5, ExportEvents, AppendView, AppendCard), which the page reads with JSON.parse.
// main.go (wasm only) is the exports; everything they do is here, untagged, so go test covers it. A job returns a
// code: 0 ok (Out holds the result), 1 refused (Out holds why), 2 panic (Out holds "panic: ...").
package main

import (
	"errors"
	"math"
	"slices"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
	"git.bnei.dev/MohammadBnei/tinker/tick/present"
	"git.bnei.dev/MohammadBnei/tinker/tick/v5doc"
)

// main never runs: a wasm-unknown module is a reactor.
func main() {}

// bridge is the page's one world. In is reused (grow-only); Out is owned here until the next call.
type bridge struct {
	g     *graph.Graph
	m     tick.Marking
	seed  []tick.Item // the tick-0 items, for reset
	log   []tick.Event
	words map[string]string
	in    []byte
	out   []byte
}

var errNoWorld = errors.New("no world loaded")

// inBuf sizes In to n bytes for the host to fill.
func (b *bridge) inBuf(n int) []byte {
	if cap(b.in) < n {
		b.in = make([]byte, n)
	}
	b.in = b.in[:n]
	return b.in
}

// call runs one job and sets Out; a panic is a code, not a trap (-panic-unwind=explicit makes recover work).
func (b *bridge) call(job func() ([]byte, error)) (code int32) {
	defer func() {
		if r := recover(); r != nil {
			msg := "unknown"
			switch x := r.(type) {
			case error:
				msg = x.Error()
			case string:
				msg = x
			}
			b.out, code = []byte("panic: "+msg), 2
		}
	}()
	out, err := job()
	if err != nil {
		b.out = []byte(err.Error())
		return 1
	}
	b.out = out
	return 0
}

// load reads a v5 world (a wire value), keeps its tick-0 items for reset and clears the log.
func (b *bridge) load() ([]byte, error) {
	doc, err := readWire(b.in)
	if err != nil {
		return nil, err
	}
	g, m, err := v5doc.Load(doc)
	if err != nil {
		return nil, err
	}
	b.g, b.m, b.seed, b.log = g, m, slices.Clone(m.Items), nil
	return tick.ExportV5(g, m), nil
}

// world is the world as it stands.
func (b *bridge) world() ([]byte, error) {
	if b.g == nil {
		return nil, errNoWorld
	}
	return tick.ExportV5(b.g, b.m), nil
}

// step runs one tick on the wishes (a wire array of {target, actor, key?, set?}); Out is this tick's events.
func (b *bridge) step() ([]byte, error) {
	if b.g == nil {
		return nil, errNoWorld
	}
	v, err := readWire(b.in)
	if err != nil {
		return nil, err
	}
	list, ok := v.([]any)
	if !ok {
		return nil, errors.New("wishes: want an array")
	}
	wishes := make([]tick.Wish, len(list))
	for i, e := range list {
		o, ok := e.(map[string]any)
		if !ok {
			return nil, errors.New("wishes: want objects")
		}
		w := &wishes[i]
		if w.Target, err = field[string](o, "target"); err != nil {
			return nil, err
		}
		if w.Actor, err = field[string](o, "actor"); err != nil {
			return nil, err
		}
		if k, ok := o["key"]; ok && k != nil {
			s, err := field[string](o, "key")
			if err != nil {
				return nil, err
			}
			w.Key = &s
		}
		if s, ok := o["set"]; ok && s != nil {
			v, err := field[bool](o, "set")
			if err != nil {
				return nil, err
			}
			w.Set = &v
		}
	}
	var es []tick.Event
	b.m, es = tick.Step(b.g, b.m, wishes, nil) // ponytail: no allow hook, the page is one user; pass one when a host gates wishes
	b.log = append(b.log, es...)
	return tick.ExportEvents(es), nil
}

// lines is the log as text lines: one tick.EventLine per event, in order (the lines a story file holds).
func (b *bridge) lines() ([]byte, error) {
	if b.g == nil {
		return nil, errNoWorld
	}
	out := make([]byte, 0, 1+len(b.log)*32)
	out = append(out, '[')
	for i, e := range b.log {
		if i > 0 {
			out = append(out, ',')
		}
		out = graph.AppendString(out, tick.EventLine(e))
	}
	return append(out, ']'), nil
}

// field reads o[k] as a T; an absent key is T's zero, a key of another type is refused (never read as zero).
func field[T any](o map[string]any, k string) (T, error) {
	var zero T
	v, ok := o[k]
	if !ok {
		return zero, nil
	}
	t, ok := v.(T)
	if !ok {
		return zero, errors.New(k + ": wrong type")
	}
	return t, nil
}

// words sets the theme's words (a wire object, id -> text) the view and the why card read.
func (b *bridge) setWords() ([]byte, error) {
	v, err := readWire(b.in)
	if err != nil {
		return nil, err
	}
	o, ok := v.(map[string]any)
	if !ok {
		return nil, errors.New("words: want an object")
	}
	words := make(map[string]string, len(o))
	for k := range o {
		if words[k], ok = o[k].(string); !ok {
			return nil, errors.New("words: " + k + " is not text")
		}
	}
	b.words = words
	return nil, nil
}

// view is the view model, focus being In's raw UTF-8 bytes.
func (b *bridge) view() ([]byte, error) {
	if b.g == nil {
		return nil, errNoWorld
	}
	v := present.Present(b.g, b.m, b.log, present.Opts{Focus: string(b.in), Words: b.words})
	return present.AppendView(nil, v), nil
}

// why is the card of {subject} or {node, key?, tick?} (tick absent: now).
func (b *bridge) why() ([]byte, error) {
	if b.g == nil {
		return nil, errNoWorld
	}
	v, err := readWire(b.in)
	if err != nil {
		return nil, err
	}
	o, ok := v.(map[string]any)
	if !ok {
		return nil, errors.New("why: want an object")
	}
	e := present.Entry{Tick: -1}
	if e.Subject, err = field[string](o, "subject"); err != nil {
		return nil, err
	}
	if e.Node, err = field[string](o, "node"); err != nil {
		return nil, err
	}
	if e.Key, err = field[string](o, "key"); err != nil {
		return nil, err
	}
	if _, ok := o["tick"]; ok {
		t, err := field[float64](o, "tick")
		if err != nil {
			return nil, err
		}
		if t != math.Trunc(t) || t < 0 || t > 1<<31 {
			return nil, errors.New("tick: want an integer from 0 to 2^31")
		}
		e.Tick = int(t)
	}
	return present.AppendCard(nil, present.WhyCard(b.g, b.m, b.log, e, b.words)), nil
}

// reset goes back to tick 0 with the loaded world's seed items and clears the log.
func (b *bridge) reset() ([]byte, error) {
	if b.g == nil {
		return nil, errNoWorld
	}
	m, err := tick.Reset(b.g, b.m, b.seed)
	if err != nil {
		return nil, err
	}
	b.m, b.log = m, nil
	return tick.ExportV5(b.g, b.m), nil
}
