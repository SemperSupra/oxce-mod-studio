package main

import (
	"crypto/sha256"
	"testing"
)

func paletteBands(v [roomW * roomH]byte) (map[byte]bool, int, int) {
	bands := map[byte]bool{}
	opaque, edge := 0, 0
	for i, c := range v {
		if c == 0 {
			continue
		}
		opaque++
		bands[c>>4] = true
		x, y := i%roomW, i/roomW
		if x == 0 || x == roomW-1 || y == 0 || y == roomH-1 {
			edge++
		}
		if c == 0x0f || c&0x0f == 15 {
			panic("reserved shade fallback used")
		}
	}
	return bands, opaque, edge
}
func TestRoomArtMeaningfulMaterialAndSilhouette(t *testing.T) {
	expectedBands := []int{0, 3, 4, 4, 5, 4, 4}
	uniq := map[[32]byte]bool{}
	for id := 0; id < 7; id++ {
		frame := roomArtFrame(id)
		bands, opaque, edge := paletteBands(frame)
		if id == 0 && (opaque != 0 || len(bands) != 0) {
			t.Fatal("blank tile not blank")
		}
		if id > 0 && (opaque < 180 || len(bands) < expectedBands[id] || edge > 0) {
			t.Fatalf("tile %d opaque=%d bands=%d edge=%d", id, opaque, len(bands), edge)
		}
		h := sha256.Sum256(frame[:])
		if uniq[h] {
			t.Errorf("duplicate room art %d", id)
		}
		uniq[h] = true
	}
}
func TestRoomArtDeterminismAndPurposefulDoor(t *testing.T) {
	for id := 0; id < 7; id++ {
		a, b := roomArtFrame(id), roomArtFrame(id)
		if a != b {
			t.Fatal("nondeterminism", id)
		}
	}
	wall, door := roomArtFrame(2), roomArtFrame(4)
	if wall == door {
		t.Fatal("door is identical to solid wall")
	}
	if door[12*32+20]>>4 != 3 {
		t.Fatal("door amber control absent")
	}
	half, solid := roomArtFrame(5), roomArtFrame(6)
	if half == solid {
		t.Fatal("cover types visually identical")
	}
}
func TestRoomArtNegativeSinglePixelDrift(t *testing.T) {
	a := roomArtFrame(1)
	changed := a
	changed[20*32+15] ^= 1
	if sha256.Sum256(a[:]) == sha256.Sum256(changed[:]) {
		t.Fatal("single-pixel mutation undetected")
	}
}
