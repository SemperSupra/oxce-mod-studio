package main

import (
	"encoding/binary"
	"testing"
)

func TestGraphBackgroundRetainsNativePlotGeometry(t *testing.T) {
	b := graphNavigation()
	if len(b) != 4+320*200 || binary.LittleEndian.Uint16(b[:2]) != 0xfffe || binary.LittleEndian.Uint16(b[2:4]) != 32000 {
		t.Fatal("expected a complete native 320x200 literal SPK frame")
	}
	p := b[4:]
	// The native series vertices must land on the grid, with a quiet cell
	// interior rather than the nested bright rectangles mistaken for buttons.
	for x := 125; x <= 312; x += 17 {
		if p[55*320+x] == 0xE9 {
			t.Fatalf("month vertex %d is missing its grid line", x)
		}
	}
	for y := 49; y <= 175; y += 14 {
		if p[y*320+150] == 0xE9 {
			t.Fatalf("scale division %d is missing its grid line", y)
		}
	}
	for y := 51; y <= 61; y++ {
		for x := 127; x <= 140; x++ {
			if p[y*320+x] != 0xE9 {
				t.Fatal("plot cell contains decoration")
			}
		}
	}
	// Data values, series and titles are drawn by stock OXCE, not baked in.
	if p[40*320+200] != 0xE9 || p[184*320+200] != 0xE9 {
		t.Fatal("background intrudes into title or month labels")
	}
}
