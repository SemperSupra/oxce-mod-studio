package main

import (
	"bytes"
	"image"
	"image/png"
	"math"
	"testing"
)

// The two factors are independently enumerated before adopting the
// combined treatment. This is a source-palette screen, not a human study.
func TestTransferPanelFactorial(t *testing.T) {
	decoded, err := png.Decode(bytes.NewReader(outputs()["multiplayer/sf-transfer-panel.png"]))
	if err != nil {
		t.Fatal(err)
	}
	im, ok := decoded.(*image.Paletted)
	if !ok || im.Bounds() != image.Rect(0, 0, 320, 200) {
		t.Fatal("transfer background must retain stock indexed dimensions")
	}
	base := quietPanel(0)
	for y := 0; y < 200; y++ {
		for x := 0; x < 320; x++ {
			want := base[y*320+x]
			if x >= 8 && x < 295 && y >= 44 && y < 172 {
				want = 0xBD
			}
			if got := im.ColorIndexAt(x, y); got != want {
				t.Fatalf("pixel (%d,%d) = %d, want %d", x, y, got, want)
			}
		}
	}
	dac := resourcePalette()
	lum := func(idx int) float64 {
		offset := 774 + idx*3 // PAL_BASESCAPE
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
	ratio := func(fg, bg int) float64 {
		f, b := lum(fg), lum(bg)
		return (math.Max(f,b)+0.05)/(math.Min(f,b)+0.05)
	}
	treatments := []struct{
		name string
		bg int
		roles [2]int
		wantPass bool
	}{
		{"original",233,[2]int{133,138},false},
		{"text_only",233,[2]int{15,31},false},
		{"field_only",189,[2]int{133,138},false},
		{"combined",189,[2]int{15,31},true},
	}
	for _, tr := range treatments {
		t.Run(tr.name,func(t *testing.T){
			// Stock TextList::mouseOver and Surface::offsetBlock(-10).
			hover := tr.bg-10
			if lower := tr.bg/16*16; hover < lower { hover = lower }
			worst := math.Inf(1)
			for _, bg := range []int{tr.bg,hover} {
				for _, fg := range tr.roles {
					worst = math.Min(worst,ratio(fg+1,bg))
				}
			}
			t.Logf("minimum core contrast %.6f",worst)
			if (worst >= 4.5) != tr.wantPass {
				t.Fatalf("source screen unexpected outcome: %.6f",worst)
			}
		})
	}
	// The separate ammo role is source-only until actual ammo transfer.
	for _, bg := range []int{189,179} {
		if ratio(48,bg)<4.5 { t.Fatal("ammo glyph core") }
	}
}
