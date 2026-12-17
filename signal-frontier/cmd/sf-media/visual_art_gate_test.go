//go:build visualqa

package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"testing"
)

// Run separately from source/loader CI: go test -tags visualqa -run '^TestArtGate' -v .
// A failing art gate means REVIEW/RED, not that stock OXCE loader tests failed.
// These tests consume owner-original generated indexed bytes; no retail assets.
func artLuma(r, g, b byte) float64 { return 0.2126*float64(r) + 0.7152*float64(g) + 0.0722*float64(b) }

func TestArtGateStockShadingRamps(t *testing.T) {
	pal := outputs()["GEODATA/PALETTES.DAT"]
	if len(pal) != 5*(256*3+6) {
		t.Fatalf("invalid source palette byte size %d", len(pal))
	}
	bad := 0
	for bank := 0; bank < 5; bank++ {
		for group := 0; group < 16; group++ {
			if checkPaletteUIOverrides(t, pal, bank, group) {
				continue
			}
			offset := bank*(256*3+6) + group*16*3
			prev := artLuma(pal[offset]*4, pal[offset+1]*4, pal[offset+2]*4)
			for shade := 1; shade < 16; shade++ {
				q := offset + 3*shade
				current := artLuma(pal[q]*4, pal[q+1]*4, pal[q+2]*4)
				// Native StandardShade adds shade within the same 16-entry group.
				// More positive shade is dimmer; hues may shift but value must not brighten.
				if current > prev+1.0 {
					bad++
				}
				prev = current
			}
		}
	}
	// All shade-overflow paths clamp to palette index 15 (the expected black sentinel).
	q := 4*(256*3+6) + 15*3
	sentinel := artLuma(pal[q]*4, pal[q+1]*4, pal[q+2]*4)
	if bad > 0 || sentinel > 32 {
		t.Errorf("ART_PALETTE_RED: %d nonmonotone shade steps in material shade groups; battlescape index15 luminance %.1f should be <=32; source-only, native not run", bad, sentinel)
	}
}

func artFrames(name string) ([][]byte, error) {
	a := outputs()
	pck, tab := a["UNITS/"+name+".PCK"], a["UNITS/"+name+".TAB"]
	if len(tab) != 512*4 {
		return nil, fmt.Errorf("%s missing 512-frame TAB", name)
	}
	out := make([][]byte, 512)
	for i := 0; i < 512; i++ {
		from := int(binary.LittleEndian.Uint32(tab[i*4:]))
		end := len(pck)
		if i+1 < 512 {
			end = int(binary.LittleEndian.Uint32(tab[(i+1)*4:]))
		}
		if from >= end || from < 0 || end > len(pck) {
			return nil, fmt.Errorf("%s frame%d bounds", name, i)
		}
		p := pck[from:end]
		if len(p) < 2 || p[len(p)-1] != 255 {
			return nil, fmt.Errorf("%s frame%d terminator", name, i)
		}
		pixels := make([]byte, 0, 1280)
		for j := 0; j < int(p[0])*32; j++ {
			pixels = append(pixels, 0)
		}
		for j := 1; j < len(p)-1; j++ {
			if p[j] == 254 {
				j++
				if j >= len(p)-1 {
					return nil, fmt.Errorf("%s bad RLE", name)
				}
				for n := 0; n < int(p[j]); n++ {
					pixels = append(pixels, 0)
				}
			} else {
				pixels = append(pixels, p[j])
			}
		}
		if len(pixels) != 1280 {
			return nil, fmt.Errorf("%s frame%d pixels %d", name, i, len(pixels))
		}
		out[i] = pixels
	}
	return out, nil
}

func artSilhouetteKey(p []byte, y0 int) string {
	minx, maxx := 32, -1
	for y := y0; y < 40; y++ {
		for x := 0; x < 32; x++ {
			if p[y*32+x] != 0 {
				if x < minx {
					minx = x
				}
				if x > maxx {
					maxx = x
				}
			}
		}
	}
	if maxx < 0 {
		return "empty"
	}
	// Translation-normalized alpha mask catches position-only fake directions/steps.
	b := make([]byte, 0, (maxx-minx+1)*(40-y0))
	for y := y0; y < 40; y++ {
		for x := minx; x <= maxx; x++ {
			if p[y*32+x] != 0 {
				b = append(b, 1)
			} else {
				b = append(b, 0)
			}
		}
	}
	return string(b)
}

func TestArtGateSurveyorEightDirectionAndWalkCycle(t *testing.T) {
	frames, e := artFrames("SFSURVEY")
	if e != nil {
		t.Fatal(e)
	}
	poses := map[string]bool{}
	for d := 0; d < 8; d++ {
		poses[artSilhouetteKey(frames[32+d], 0)] = true
	}
	if len(poses) < 4 {
		t.Errorf("ART_SILHOUETTE_RED: surveyor %d normalized standing silhouettes across 8 facings; need at least 4 meaningful distinct views, not horizontal translations", len(poses))
	}
	gait := map[string]bool{}
	for phase := 0; phase < 8; phase++ {
		gait[artSilhouetteKey(frames[56+phase], 26)] = true
	}
	if len(gait) < 3 {
		t.Errorf("ART_MOTION_RED: surveyor %d lower-body silhouettes across 8 walking phases; need at least 3 distinct gait silhouettes", len(gait))
	}
}

func TestArtGateHandItemNotFullCharacter(t *testing.T) {
	a := outputs()
	if bytes.Equal(a["UNITS/HANDOB.PCK"], a["UNITS/SFSURVEY.PCK"]) {
		t.Error("ART_HANDOB_RED: full 512-frame HANDOB is byte-identical to complete surveyor sprite; stock getHandSprite selects hand-held item frames, not whole persons")
	}
}

func TestArtGatePixelTransparencyAndFrameBoundaries(t *testing.T) {
	// This negative-control-independent format check passes today and stays shared
	// with the art gate, so future pose improvements cannot break PCK decoding.
	for _, name := range []string{"SFSURVEY", "SFPROBE", "BIGOBS", "FLOOROB", "HANDOB"} {
		f, e := artFrames(name)
		if e != nil {
			t.Fatal(e)
		}
		if len(f) != 512 || len(f[0]) != 1280 {
			t.Fatal(name)
		}
		for _, p := range f {
			for _, v := range p {
				if v >= 254 {
					t.Fatalf("%s includes PCK control literal", name)
				}
			}
		}
	}
}
