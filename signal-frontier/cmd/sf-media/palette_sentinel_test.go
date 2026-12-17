package main

import (
	"bytes"
	"testing"
)

// MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d
// ShaderDraw.h StandardShade/ColorReplace use index 15 when a 16-color shade
// band is crossed. The original source bank 4 index 15 was bright green.
func TestSourcePaletteShadeOverflowSentinelIsDark(t *testing.T) {
	b := resourcePalette()
	if len(b) != 5*(256*3+6) {
		t.Fatalf("wrong five-bank RGB6 palette length with native separators: %d", len(b))
	}
	for bank := 0; bank < 5; bank++ {
		idx := bank*(256*3+6) + 15*3
		if b[idx] != 0 || b[idx+1] != 0 || b[idx+2] != 0 {
			t.Fatalf("bank %d overflow sentinel index15 must be black, got DAC6 %v", bank, b[idx:idx+3])
		}
	}
	if !bytes.Equal(b, supplemental()["GEODATA/PALETTES.DAT"]) {
		t.Fatal("loader palette drifted from source palette generator")
	}
}

func TestCurrentOriginalIndexedSpriteSourcesDoNotUseShadeSentinel(t *testing.T) {
	for _, kind := range []string{"surveyor", "probe", "bigobs", "floorob", "handob"} {
		pck, _ := spriteSet(kind)
		if bytes.IndexByte(pck, 15) >= 0 {
			t.Fatalf("sprite %s directly uses overflow sentinel index15", kind)
		}
	}
	for _, phase := range []int{0, 3, 7, 11, 13} {
		scr := screen(320, 200, phase)
		if bytes.IndexByte(scr, 15) >= 0 {
			t.Fatalf("screen phase%d directly uses index15", phase)
		}
	}
}
