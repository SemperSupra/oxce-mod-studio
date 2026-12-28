package main

import "testing"

func TestRelaySelectionAndCollapse(t *testing.T) {
	for _, bank := range []int{32, 267} {
		for d := 0; d < 8; d++ {
			frame := artFrame("surveyor", bank+d)
			original := surveyPart(0, d, 0)
			dark, seal := 0, 0
			for i, p := range frame {
				y := i / spriteWidth
				if (p == 0) != (original[i] == 0) {
					t.Fatalf("silhouette changed at frame %d pixel %d", bank+d, i)
				}
				if y <= 7 && p == 0x49 {
					dark++
				}
				if y >= 11 && y <= 12 && p == spriteIvory {
					seal++
				}
				if original[i] == spriteCyan && p != spriteCyan {
					t.Fatalf("optics or antenna lost at %d", bank+d)
				}
			}
			if dark < 6 || seal < 2 {
				t.Fatalf("crown or seal lost at %d", bank+d)
			}
		}
	}
	for f := 264; f < 267; f++ {
		n := 0
		for _, p := range artFrame("probe", f) {
			if p == spriteRed {
				t.Fatalf("live red strip on collapsed frame %d", f)
			}
			if p == 0x69 {
				n++
			}
		}
		if n < 6 || n >= 11 {
			t.Fatalf("broken strip lost at %d", f)
		}
	}
}

func TestRelayRimPreservesSelectorLane(t *testing.T) {
	for _, bank := range []int{32, 267} {
		for d := 0; d < 8; d++ {
			f := artFrame("surveyor", bank+d)
			neck := 16 + facingX[d]/2
			sides := [2]int{}
			for i, ink := range f {
				if ink != 0x40 {
					continue
				}
				x, y := i%spriteWidth-neck, i/spriteWidth
				if abs(x) < 3 || abs(x) > 4 || y < 6 || y > 10 {
					t.Fatalf("reflector outside guard at %d/%d", bank+d, i)
				}
				if x < 0 {
					sides[0]++
				} else {
					sides[1]++
				}
			}
			if sides[0] < 2 || sides[1] < 2 {
				t.Fatalf("rim missing %d %v", bank+d, sides)
			}
		}
	}
}
