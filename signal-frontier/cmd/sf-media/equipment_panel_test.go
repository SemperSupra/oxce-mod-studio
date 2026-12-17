package main

import (
	"bytes"
	"image"
	"image/png"
	"math"
	"testing"
)

func TestEquipmentPanelAndNativeCoreContrast(t *testing.T) {
	asset := outputs()["multiplayer/sf-equipment-panel.png"]
	decoded, err := png.Decode(bytes.NewReader(asset))
	if err != nil {
		t.Fatal(err)
	}
	im, ok := decoded.(*image.Paletted)
	if !ok || im.Bounds() != image.Rect(0, 0, 320, 200) {
		t.Fatal("equipment background must retain stock indexed dimensions")
	}
	base := quietPanel(0)
	for y := 0; y < 200; y++ {
		for x := 0; x < 320; x++ {
			want := base[y*320+x]
			if x >= 8 && x < 296 && y >= 40 && y < 168 {
				want = 0xBD
			}
			if got := im.ColorIndexAt(x, y); got != want {
				t.Fatalf("pixel (%d,%d) = %d, want %d", x, y, got, want)
			}
		}
	}
	// Pinned stock TextList::mouseOver uses Surface::offsetBlock(-10).
	// A 0xBD field yields 0xB3 on hover, never the old bright 0xE0.
	// Text::PaletteShift adds the stock font's nonzero shade index to color.
	dac := resourcePalette()
	lum := func(bank, idx int) float64 {
		offset := bank*774 + idx*3
		var rgb [3]float64
		for i := range rgb {
			x := float64(dac[offset+i])*4/255
			if x <= 0.04045 {
				rgb[i] = x / 12.92
			} else {
				rgb[i] = math.Pow((x+0.055)/1.055, 2.4)
			}
		}
		return 0.2126*rgb[0] + 0.7152*rgb[1] + 0.0722*rgb[2]
	}
	for _, bg := range []int{0xBD, 0xB3} {
		for _, fg := range []int{0x10, 0x20, 0x30} {
			ratio := (lum(1, fg) + 0.05) / (lum(1, bg) + 0.05)
			if ratio < 4.5 {
				t.Fatalf("core contrast %.2f for fg=%d bg=%d", ratio, fg, bg)
			}
		}
	}
}
