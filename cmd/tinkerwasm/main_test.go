//go:build wasm || tinygo.wasm

package main

import "testing"

func TestRun(t *testing.T) {
	if n := run(4); n <= 0 {
		t.Fatalf("run = %d", n)
	}
}
