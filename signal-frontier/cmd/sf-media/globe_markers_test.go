package main

import (
	"bytes"
	"image"
	"image/png"
	"testing"
)

func TestGlobeMarkerRolesAndBlink(t *testing.T) {
	data := globeMarkersPNG()
	decoded, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	im, ok := decoded.(*image.Paletted)
	if !ok || im.Bounds() != image.Rect(0, 0, 27, 3) {
		t.Fatal("stock GlobeMarkers requires nine indexed 3x3 frames")
	}
	if !bytes.Equal(data, globeMarkersPNG()) {
		t.Fatal("nondeterministic markers")
	}
	seen := map[uint16]bool{}
	for frame := 0; frame < 9; frame++ {
		var mask uint16
		pixels := 0
		for y := 0; y < 3; y++ {
			for x := 0; x < 3; x++ {
				index := im.ColorIndexAt(frame*3+x, y)
				if index == 0 {
					_, _, _, alpha := im.Palette[index].RGBA()
					if alpha != 0 {
						t.Fatal("transparent background lost")
					}
					continue
				}
				mask |= 1 << uint(y*3+x)
				pixels++
				// Globe::drawTarget adds one for the alternate blink phase.
				// Both phases must stay opaque and in the same shade bank.
				if index == 255 || index/16 != (index+1)/16 {
					t.Fatalf("unsafe blink index %d in frame %d", index, frame)
				}
				for _, shade := range []uint8{index, index + 1} {
					r, g, b, a := im.Palette[shade].RGBA()
					if a != 65535 || r+g+b < 3*24000 {
						t.Fatalf("invisible blink shade %d in frame %d", shade, frame)
					}
				}
			}
		}
		if pixels < 4 || seen[mask] {
			t.Fatalf("frame %d must be nonempty and distinguishable without color", frame)
		}
		seen[mask] = true
	}
	// The consumer's actual three strategic states must not collapse back
	// to the same icon during output integration or refactoring.
	if !bytes.Equal(outputs()["multiplayer/sf-globe-markers.png"], data) {
		t.Fatal("generated output does not use the qualified marker sheet")
	}
}
