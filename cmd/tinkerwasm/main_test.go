package main

import "testing"

func TestWorld(t *testing.T) {
	if n := world(4); n <= 0 {
		t.Fatalf("world = %d", n)
	}
}
