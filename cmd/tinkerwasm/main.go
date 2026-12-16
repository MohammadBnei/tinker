//go:build wasm || tinygo.wasm

package main

import "unsafe"

// h is the module's one handle: a //go:wasmexport function takes no receiver.
var h = &bridge{}

func addr(p []byte) uint32 {
	if len(p) == 0 {
		return 0
	}
	return uint32(uintptr(unsafe.Pointer(&p[0]))) //nolint:gosec // G103,G115: wasm32 pointers fit uint32
}

//go:wasmexport in
func inPtr(n uint32) uint32 { return addr(h.inBuf(int(n))) }

//go:wasmexport out
func outPtr() uint32 { return addr(h.out) }

//go:wasmexport outlen
func outLen() uint32 { return uint32(len(h.out)) } //nolint:gosec // G115: wasm32 lengths fit uint32

//go:wasmexport load
func load() int32 { return h.call(h.load) }

//go:wasmexport step
func step() int32 { return h.call(h.step) }

//go:wasmexport lines
func lines() int32 { return h.call(h.lines) }

//go:wasmexport world
func world() int32 { return h.call(h.world) }

//go:wasmexport words
func words() int32 { return h.call(h.setWords) }

//go:wasmexport view
func view() int32 { return h.call(h.view) }

//go:wasmexport why
func why() int32 { return h.call(h.why) }

//go:wasmexport reset
func reset() int32 { return h.call(h.reset) }
