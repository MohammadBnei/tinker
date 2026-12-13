//go:build wasm || tinygo.wasm

package main

// run is the module's one export: see world.
//
//go:wasmexport run
func run(ticks int32) int32 { return world(ticks) }
