package main

import (
	"bytes"
	"crypto/sha256"
	"testing"
)

func countOpaque(im [spritePixels]byte) int {
	n := 0
	for _, c := range im {
		if c != 0 {
			n++
		}
	}
	return n
}
func silhouetteKey(im [spritePixels]byte, ymin int) string {
	minx, maxx := 32, -1
	for y := ymin; y < 40; y++ {
		for x := 0; x < 32; x++ {
			if im[y*32+x] != 0 {
				if x < minx {
					minx = x
				}
				if x > maxx {
					maxx = x
				}
			}
		}
	}
	if maxx == -1 {
		return "empty"
	}
	b := make([]byte, 0, (maxx-minx+1)*(40-ymin))
	for y := ymin; y < 40; y++ {
		for x := minx; x <= maxx; x++ {
			if im[y*32+x] != 0 {
				b = append(b, 1)
			} else {
				b = append(b, 0)
			}
		}
	}
	return string(b)
}
func TestPaletteRamps(t *testing.T) {
	p := resourcePalette()
	if len(p) != 3870 {
		t.Fatal(len(p))
	}
	for bank := 0; bank < 5; bank++ {
		for g := 0; g < 16; g++ {
			if checkPaletteUIOverrides(t, p, bank, g) {
				continue
			}
			prev := 10000
			for step := 0; step < 16; step++ {
				i := bank*(256*3+6) + (g*16+step)*3
				lum := int(p[i])*3 + int(p[i+1])*6 + int(p[i+2])
				if lum > prev {
					t.Fatalf("bank%d group%d step%d luma rises", bank, g, step)
				}
				prev = lum
			}
		}
	}
	for bank := 0; bank < 5; bank++ {
		i := bank*(256*3+6) + 15*3
		if p[i]+p[i+1]+p[i+2] != 0 {
			t.Fatal("sentinel")
		}
	}
}
func TestCompositePoseAndGait(t *testing.T) {
	for _, kind := range []string{"surveyor", "probe"} {
		poses := map[string]bool{}
		gait := map[string]bool{}
		for d := 0; d < 8; d++ {
			torso := artFrame(kind, 32+d)
			if countOpaque(torso) < 45 {
				t.Fatalf("%s torso%d blank", kind, d)
			}
			poses[silhouetteKey(torso, 0)] = true
		}
		for phase := 0; phase < 8; phase++ {
			leg := artFrame(kind, 56+phase)
			if countOpaque(leg) < 8 {
				t.Fatalf("%s leg%d blank", kind, phase)
			}
			gait[silhouetteKey(leg, 24)] = true
		}
		if (kind == "surveyor" && len(poses) != 8) || (kind == "probe" && len(poses) < 6) {
			t.Errorf("%s %d distinct facings", kind, len(poses))
		}
		if kind == "surveyor" && len(gait) < 3 {
			t.Errorf("%s %d unique gaits", kind, len(gait))
		}
		t.Logf("%s facings=%d walk_lowerbody=%d", kind, len(poses), len(gait))
	}
}
func TestItemIsNotPerson(t *testing.T) {
	s := artFrame("surveyor", 32)
	for _, kind := range []string{"bigobs", "floorob", "handob"} {
		v := artFrame(kind, 120)
		if countOpaque(v) < 10 || countOpaque(v) > 370 {
			t.Errorf("%s bad item occupancy %d", kind, countOpaque(v))
		}
		if sha256.Sum256(v[:]) == sha256.Sum256(s[:]) {
			t.Fatal("equipment copied torso")
		}
	}
}
func TestPCKExactFormat(t *testing.T) {
	for _, k := range []string{"surveyor", "probe", "handob", "bigobs", "floorob"} {
		pck, tab := spriteSet(k)
		if len(pck) != 512*1282 || len(tab) != 2048 {
			t.Fatal(k, len(pck), len(tab))
		}
	}
}
func TestPNGPaletteMatchesDAC(t *testing.T) {
	pal := originalPNGPalette()
	for idx := 1; idx < 256; idx++ {
		r, g, b, a := pal[idx].RGBA()
		p := resourcePalette()
		if byte(r/257) != p[idx*3]*4 || byte(g/257) != p[idx*3+1]*4 || byte(b/257) != p[idx*3+2]*4 || a != 65535 {
			t.Fatal(idx)
		}
	}
}
func TestScreenDistinctAndReadableSource(t *testing.T) {
	a := screen(320, 200, 3)
	b := screen(320, 200, 7)
	if len(a) != 64000 || len(b) != 64000 {
		t.Fatal("raw dimensions")
	}
	palette := resourcePalette()
	seen := map[byte]bool{}
	for _, x := range a {
		if x == 0 || x == 15 {
			t.Fatalf("reserved index %d", x)
		}
		seen[x] = true
		if int(x)*3+2 >= len(palette) {
			t.Fatal("unknown index")
		}
	}
	if len(seen) < 7 {
		t.Errorf("source screen only %d colors", len(seen))
	}
	if sha256.Sum256(a) == sha256.Sum256(b) {
		t.Error("all background phases identical")
	}
}

func TestArtNegativeDistinctPoseAndPixelDrift(t *testing.T) {
	first := artFrame("surveyor", 56)
	second := artFrame("surveyor", 57)
	if sha256.Sum256(first[:]) == sha256.Sum256(second[:]) {
		t.Fatal("real consecutive stride frames collapsed")
	}
	damaged := second
	damaged[27*32+17] ^= 1
	if sha256.Sum256(damaged[:]) == sha256.Sum256(second[:]) {
		t.Fatal("single-pixel mutation was undetected")
	}
	// A generated copy of an unrelated equipment silhouette is not permitted.
	body, tool := artFrame("surveyor", 32), artFrame("handob", 120)
	if sha256.Sum256(body[:]) == sha256.Sum256(tool[:]) {
		t.Fatal("role duplicate")
	}
}

func TestThreeEquipmentRoleFamilies(t *testing.T) {
	for _, kind := range []string{"handob", "bigobs", "floorob"} {
		seen := map[[32]byte]bool{}
		for _, f := range []int{120, 128, 136} {
			p := artFrame(kind, f)
			if countOpaque(p) < 12 {
				t.Fatalf("%s role %d blank", kind, f)
			}
			seen[sha256.Sum256(p[:])] = true
		}
		if len(seen) != 3 {
			t.Fatalf("%s does not show three different item roles", kind)
		}
	}
}

// Item source sheets are role-specific, not permission to paint every 512-slot
// sprite set. Only three original named ranges are backed by M0 rules.
func TestEquipmentNoUnassignedSlotPollution(t *testing.T) {
	for _, kind := range []string{"handob", "bigobs", "floorob"} {
		for _, slot := range []int{0, 7, 64, 119, 144, 255, 511} {
			got := countOpaque(artFrame(kind, slot))
			if got != 0 {
				t.Errorf("%s unassigned sprite slot %d is polluted by %d opaque pixels", kind, slot, got)
			}
		}
		for _, slot := range []int{120, 127, 128, 135, 136, 143} {
			if countOpaque(artFrame(kind, slot)) == 0 {
				t.Errorf("%s assigned slot %d is blank", kind, slot)
			}
		}
	}
}

// One-pixel guard band: catches direction-specific vane/limb clipping at the
// native 32x40 sprite viewport, including all frames not in contact sheets.
func TestUnitSourceFramesHaveNoBorderClipping(t *testing.T) {
	for _, kind := range []string{"surveyor", "probe"} {
		for frame := 0; frame < 512; frame++ {
			im := artFrame(kind, frame)
			for y := 0; y < 40; y++ {
				if im[y*32] != 0 || im[y*32+31] != 0 {
					t.Errorf("%s frame %d x border touched at row %d", kind, frame, y)
					break
				}
			}
			for x := 0; x < 32; x++ {
				if im[x] != 0 || im[39*32+x] != 0 {
					t.Errorf("%s frame %d y border touched at col %d", kind, frame, x)
					break
				}
			}
		}
	}
}

// The probe is a hovering machine, not a legged soldier. All eight locomotion
// frames must convey a distinct directed propulsion impulse through shape.
// This detects the B34 five-unique-phase regression without inspecting only
// representative frames. It remains source-only until native OXCE playback.
func TestProbeEightDistinctPropulsionPhases(t *testing.T) {
	for direction := 0; direction < 8; direction++ {
		distinct := map[[32]byte]bool{}
		for phase := 0; phase < 8; phase++ {
			frame := artFrame("probe", 56+direction*24+phase)
			distinct[sha256.Sum256(frame[:])] = true
		}
		if len(distinct) != 8 {
			t.Errorf("probe heading %d propulsion has %d distinct frames, want 8", direction, len(distinct))
		}
	}
}

// Stock strategic widgets use labels at 2..6 and 8..12 and bevels at 134..143. GraphsState also assigns
// index 13 to its first toggle, so that one entry is an explicit UI color.
// Compare every other entry in these groups to the tactical palette.
func checkPaletteUIOverrides(t *testing.T, p []byte, bank, group int) bool {
	t.Helper()
	if group == 0 && (bank == 0 || bank == 1 || bank == 3) {
		want := make([]byte, 48)
		copy(want[2*3:7*3], []byte{62, 60, 53, 56, 55, 51, 30, 35, 38, 6, 9, 13, 4, 6, 9})
		copy(want[8*3:13*3], []byte{62, 48, 23, 58, 42, 16, 29, 22, 16, 6, 9, 13, 4, 6, 9})
		if !bytes.Equal(p[bank*774:bank*774+48], want) {
			t.Fatalf("strategic type or adjacent reserved shade changed in bank %d", bank)
		}
		return true
	}
	if bank == 2 && group == 0 {
		want := append([]byte(nil), p[4*774:4*774+16*3]...)
		copy(want[13*3:14*3], []byte{62, 60, 53})
		if !bytes.Equal(p[2*774:2*774+16*3], want) {
			t.Fatal("graph toggle color or adjacent palette entries changed")
		}
		return true
	}
	if bank > 2 || group != 8 {
		return false
	}
	want := append([]byte(nil), p[4*774+128*3:4*774+144*3]...)
	copy(want[6*3:], []byte{25, 51, 47, 15, 41, 36, 7, 32, 25, 2, 22, 16, 0, 13, 8, 42, 47, 20, 32, 38, 14, 24, 30, 10, 16, 21, 6, 9, 13, 3})
	if !bytes.Equal(p[bank*774+128*3:bank*774+144*3], want) {
		t.Fatalf("strategic UI group mismatch bank %d", bank)
	}
	return true
}
