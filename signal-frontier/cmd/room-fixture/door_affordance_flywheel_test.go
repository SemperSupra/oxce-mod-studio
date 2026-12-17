package main

import "testing"

// RED before changes: a door must communicate the control at native 1x
// even when cyan and amber material groups are hard to distinguish.
// Does NOT claim stock OXCE door action, state or Q4.
func TestDoorHasLargeIndependentControlSilhouette(t *testing.T) {
	door := roomArtFrame(4)
	solid := roomArtFrame(2)
	if door == solid {
		t.Fatal("door duplicates wall")
	}
	controlled := 0
	for y := 10; y <= 16; y++ {
		for x := 18; x <= 23; x++ {
			p := door[y*roomW+x]
			if (p >> 4) == 3 {
				controlled++
			}
		}
	}
	if controlled < 13 {
		t.Fatalf("door control occupies only %d high-contrast warm pixels; need >=13 native pixels", controlled)
	}
}
