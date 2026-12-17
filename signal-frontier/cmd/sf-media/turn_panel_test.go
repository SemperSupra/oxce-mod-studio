//go:build visualqa

package main

import (
	"bytes"
	"testing"
)

// Inventory::drawItems uses the frame origin, even for one-slot objects.
// Exercise the delivered PCK and TAB including any contour and shadow pixels.
func TestArtGateInventorySlotFootprints(t *testing.T) {
	frames, err := artFrames("BIGOBS")
	if err != nil {
		t.Fatal(err)
	}
	shapes := map[[16]uint16]int{}
	for n := 120; n < 144; n++ {
		var shape [16]uint16
		for i, index := range frames[n] {
			if index == 0 {
				continue
			}
			x, y := i%32, i/32
			if x >= 16 || y >= 16 {
				t.Fatalf("BIGOBS %d paints outside its slot at %d,%d", n, x, y)
			}
			shape[y] |= 1 << x
		}
		if shape == [16]uint16{} {
			t.Fatalf("empty BIGOBS %d", n)
		}
		if other, seen := shapes[shape]; seen && other/8 != n/8 {
			t.Errorf("items %d and %d differ only by color", other, n)
		}
		shapes[shape] = n
	}
}

func TestArtGateInventorySuitClearance(t *testing.T) {
	for _, box := range []struct {
		name       string
		x, y, w, h int
	}{
		{"item name", 8, 34, 136, 9}, {"pack", 8, 64, 65, 33},
		{"belt", 80, 112, 65, 17}, {"hands", 208, 72, 65, 49}, {"ground", 0, 140, 320, 60},
	} {
		for y := box.y; y < box.y+box.h; y++ {
			for x := box.x; x < box.x+box.w; x++ {
				if paperdollPixel(x, y) != 0 {
					t.Fatalf("suit obscures %s at %d,%d", box.name, x, y)
				}
			}
		}
	}
}

// Bounds and nonzero-pixel inversion follow BattlescapeState and
// BattlescapeButton in stock 668880bb. Ruleset colors are checked in Python.
func TestArtGateTurnControls(t *testing.T) {
	p, err := decodePanelSPK(loaderResources()["UFOGRAPH/ICONS.PCK"])
	if err != nil {
		t.Fatal(err)
	}
	p = p[144*320:]
	for y := 6; y < 11; y++ {
		if !bytes.Equal(p[y*320+232:y*320+235], []byte{16, 16, 16}) {
			t.Fatal("layer icon intrudes into the black 3x5 layer number")
		}
	}
	names := map[string]bool{}
	for _, b := range []struct {
		name              string
		x, y, w, h, color int
	}{
		{"OFF", 60, 33, 17, 11, 67}, {"SNAP", 78, 33, 17, 11, 35},
		{"AIM", 60, 45, 17, 11, 35}, {"AUTO", 78, 45, 17, 11, 35},
		{"clear TU", 49, 33, 10, 23, 35}, {"reserve kneel", 96, 33, 10, 23, 35},
	} {
		low, high := b.color-3, b.color+9
		var mask []byte
		for y := b.y; y < b.y+b.h; y++ {
			for x := b.x; x < b.x+b.w; x++ {
				index := int(p[y*320+x])
				inverse := 2*(b.color+3) - index
				if index == 0 || inverse < low || inverse > high {
					t.Fatalf("%s inversion %d to %d outside paired shades at %d,%d", b.name, index, inverse, x, y)
				}
				mask = append(mask, byte(index-low))
			}
		}
		if bytes.Count(mask, []byte{0}) < 12 || bytes.Count(mask, []byte{12}) < 24 || names[string(mask)] {
			t.Errorf("%s missing or duplicate foreground/background", b.name)
		}
		names[string(mask)] = true
	}
}
