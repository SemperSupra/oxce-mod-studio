// Original indexed player-facing controls for pinned stock OXCE 8.6.5.
// Coordinates and frame identities follow the native consumers; no engine
// changes, mission bindings, copied retail pixels or native acceptance claims.
package main

import (
	"bytes"
	"image"
	"image/png"

	"github.com/SemperSupra/oxce-mod-studio/signal-frontier/pkg/oxceasset"
)

// Keep the existing 512-frame shared-offset contract for these UI sheets.
// Encode only actual pixels and transparent runs; the stock PCK reader loads
// sequentially and uses TAB to determine frame count, not to seek per frame.
func controlPCK(count int, render func(int) [spritePixels]byte) ([]byte, []byte) {
	pck, tab, err := oxceasset.EncodePCK(spriteWidth, spriteHeight, count, oxceasset.Compact, func(n int) []byte {
		frame := render(n)
		return frame[:]
	})
	if err != nil {
		panic(err)
	} // fixed, source-owned dimensions and indices
	return pck, tab
}

// Map.cpp draws 0..2 behind and 3..5 in front of the selected tile;
// 6..10 are aiming crosshairs, 11..16 are paired action markers.
func cursorFrame(n int) [spritePixels]byte {
	var a pixelArt
	if n < 6 {
		c := []byte{0x52, 0x31, 0x42}[n%3]
		if n < 3 {
			a.line(1, 23, 16, 15, c)
			a.line(16, 15, 30, 23, c)
		} else {
			a.line(1, 23, 16, 31, c)
			a.line(16, 31, 30, 23, c)
		}
		// The level-below cursor is dashed, not merely a different hue.
		if n%3 == 2 {
			for i := range a.pix {
				if (i%32)%4 >= 2 {
					a.pix[i] = 0
				}
			}
		}
	} else if n < 11 {
		c := byte(0x52)
		if n > 6 {
			c = 0x31
		}
		r := 5 + (n-6)%4
		a.line(16-r, 22, 12, 22, c)
		a.line(20, 22, 16+r, 22, c)
		a.line(16, 22-r, 16, 18, c)
		a.line(16, 26, 16, 22+r, c)
		a.dot(16, 22, 0x12)
	} else if n < 17 {
		// Distinct psi / waypoint / throw shapes, same two-phase cadence.
		c := []byte{0x62, 0x22, 0x32}[(n-11)/2]
		y := 12 - (n-11)%2
		switch (n - 11) / 2 {
		case 0:
			a.line(10, y, 16, y+5, c)
			a.line(22, y, 16, y+5, c)
			a.line(16, y+5, 16, y+10, c)
		case 1:
			a.line(16, y, 16, y+10, c)
			a.line(16, y, 23, y+2, c)
			a.line(23, y+2, 16, y+5, c)
		case 2:
			a.line(10, y+8, 14, y+1, c)
			a.line(14, y+1, 19, y, c)
			a.line(19, y, 23, y+8, c)
			a.dot(23, y+8, 0x12)
		}
	}
	return a.pix
}

func responderIcon(a *pixelArt) {
	// Compact top-down expedition shuttle, recognizable without color.
	a.rect(13, 5, 18, 26, 0xB2)
	a.line(15, 2, 10, 14, 0x12)
	a.line(16, 2, 21, 14, 0x12)
	a.rect(13, 8, 18, 22, 0x14)
	a.rect(14, 9, 17, 12, 0x24)
	for y := 16; y <= 25; y++ {
		span := (y-16)/2 + 3
		a.rect(16-span, y, 15+span, y, 0x44)
	}
	a.rect(13, 22, 18, 26, 0x34)
	a.rect(10, 24, 12, 27, 0xB2)
	a.rect(19, 24, 21, 27, 0xB2)
	a.dot(11, 27, 0x22)
	a.dot(20, 27, 0x22)
}

// BaseView uses 32x32 grid cells in 32x40 frames. RuleCraft uses sprite+33
// for BASEBITS and sprite+0/+11 for INTICON. Only mapped roles are painted.
func baseFrame(n int) [spritePixels]byte {
	var a pixelArt
	switch n {
	case 0, 1, 2, 4, 5:
		a.rect(0, 0, 31, 31, 0xB3)
		a.rect(1, 1, 30, 30, 0xD6)
		a.line(1, 1, 30, 1, 0x46)
		a.line(1, 1, 1, 30, 0x46)
		if n != 0 {
			a.rect(3, 3, 28, 28, 0x46)
			a.rect(5, 5, 26, 26, 0xB3)
			a.rect(8, 8, 23, 23, 0x48)
			if n == 2 {
				a.rect(10, 10, 21, 21, 0x14)
				a.rect(13, 10, 18, 21, 0xD5)
				a.line(15, 9, 15, 23, 0x32)
			} else if n == 4 || n == 5 {
				for x := 6; x < 26; x += 5 {
					a.line(x, 6, x, 25, 0x35)
				}
			}
		}
	case 7:
		a.rect(0, 12, 31, 19, 0xB2)
		a.rect(0, 14, 31, 17, 0x45)
	case 8:
		a.rect(12, 0, 19, 31, 0xB2)
		a.rect(14, 0, 17, 31, 0x45)
	case 41:
		// 16x16 mini-base grid slot (MiniBaseView::MINI_SIZE + 2).
		a.rect(0, 0, 15, 15, 0xB3)
		a.rect(1, 1, 14, 14, 0xE9)
		for g := 4; g <= 12; g += 2 {
			a.line(g, 2, g, 13, 0xEA)
			a.line(2, g, 13, g, 0xEA)
		}
	case 17:
		a.rect(11, 8, 20, 23, 0x14)
		a.rect(14, 8, 17, 23, 0xD5)
		a.line(15, 9, 15, 22, 0x32)
	case 18: // crew quarters: two bunks and a locker
		a.rect(7, 7, 24, 24, 0xD6)
		for _, x := range []int{8, 19} {
			a.rect(x, 8, x+4, 18, 0x12)
			a.rect(x, 12, x+4, 18, 0x44)
			a.rect(x, 21, x+4, 24, 0x73)
		}
	case 19: // research bench, instrument and two seats
		a.rect(7, 7, 24, 24, 0xD6)
		a.rect(8, 9, 23, 14, 0x43)
		a.rect(10, 10, 14, 12, 0x22)
		a.rect(18, 10, 21, 12, 0x12)
		a.rect(11, 18, 14, 21, 0x33)
		a.rect(18, 18, 21, 21, 0x33)
	case 20: // supply crates, alternating sizes
		a.rect(7, 7, 24, 24, 0xD6)
		for _, xy := range [][2]int{{8, 8}, {17, 8}, {8, 17}, {17, 17}} {
			x, y := xy[0], xy[1]
			a.rect(x, y, x+6, y+6, 0x73)
			a.line(x, y, x+6, y, 0x12)
			a.line(x+3, y+1, x+3, y+5, 0xB2)
		}
	case 21: // responder parking guides, craft drawn by stock BaseView
		a.rect(6, 6, 25, 25, 0xD6)
		for y := 8; y <= 24; y += 4 {
			a.line(7, y, 8, y+1, 0x32)
			a.line(23, y, 24, y+1, 0x32)
		}
	case 33:
		responderIcon(&a)
	case 42, 43, 44, 45, 46, 47:
		rankBadge(&a, n-42)
	}
	return a.pix
}

func craftFrame(n int) [spritePixels]byte {
	var a pixelArt
	if n == 0 || n == 11 {
		responderIcon(&a)
	}
	return a.pix
}

func arrow(a *pixelArt, x, y, direction int, c byte) {
	a.line(x, y-3*direction, x, y+3*direction, c)
	a.line(x-3, y, x, y-3*direction, c)
	a.line(x+3, y, x, y-3*direction, c)
}

func controlButton(kind string) [spritePixels]byte {
	var a pixelArt
	a.rect(0, 0, 31, 15, 0xB1)
	a.rect(1, 1, 30, 14, 0x4B)
	a.line(1, 1, 30, 1, 0x43)
	a.line(1, 1, 1, 14, 0x45)
	a.line(2, 14, 30, 14, 0xB9)
	a.line(30, 2, 30, 14, 0xB9)
	c := byte(0x12)
	switch kind {
	case "unit-up", "unit-down", "map-up", "map-down":
		dir := 1
		if kind == "unit-down" || kind == "map-down" {
			dir = -1
		}
		arrow(&a, 21, 8, dir, c)
		if kind == "unit-up" || kind == "unit-down" {
			a.ellipse(9, 5, 2, 2, c)
			a.rect(7, 8, 11, 11, 0x20)
		} else {
			a.line(4, 9, 9, 6, 0x20)
			a.line(9, 6, 14, 9, 0x20)
			a.line(14, 9, 9, 12, 0x20)
			a.line(9, 12, 4, 9, 0x20)
		}
	case "map":
		a.rect(8, 4, 23, 11, 0xB3)
		for x := 9; x <= 21; x += 4 {
			a.line(x, 4, x, 11, 0x20)
		}
		a.line(8, 8, 23, 8, 0x20)
		a.rect(14, 6, 16, 8, c)
	case "kneel", "stand":
		a.ellipse(14, 4, 2, 2, c)
		a.line(14, 6, 14, 10, c)
		if kind == "kneel" {
			a.line(14, 10, 19, 10, 0x32)
			a.line(19, 10, 19, 12, 0x32)
			a.line(14, 10, 10, 12, c)
		} else {
			a.line(14, 10, 12, 12, c)
			a.line(14, 10, 16, 12, c)
			arrow(&a, 23, 8, 1, 0x32)
		}
	case "kit":
		a.rect(9, 4, 22, 12, 0xB2)
		a.rect(11, 5, 20, 11, 0x34)
		a.line(13, 3, 18, 3, c)
		a.line(9, 8, 22, 8, c)
	case "center":
		a.ellipse(16, 8, 5, 5, 0x20)
		a.rect(14, 6, 18, 10, 0xB3)
		a.dot(16, 8, c)
	case "next", "stop":
		a.ellipse(8, 5, 2, 2, c)
		a.rect(6, 8, 10, 11, 0x20)
		a.line(14, 8, 23, 8, c)
		a.line(20, 5, 23, 8, c)
		a.line(20, 11, 23, 8, c)
		if kind == "stop" {
			a.line(26, 4, 26, 12, 0x32)
		}
	case "layers":
		// NumberText draws a black 3x5 digit at (24,6). Keep it clear.
		for y := 5; y <= 11; y += 3 {
			a.line(4, y, 11, y-2, c)
			a.line(11, y-2, 18, y, c)
		}
		a.rect(22, 4, 28, 12, 0x10)
	case "help":
		// PauseState opens here. A question mark implied a help screen.
		a.rect(11, 4, 13, 11, c)
		a.rect(18, 4, 20, 11, c)
	case "turn":
		a.ellipse(8, 8, 5, 5, 0x30)
		a.ellipse(8, 8, 4, 4, 0xBB)
		a.line(8, 8, 8, 5, c)
		a.line(8, 8, 10, 8, c)
		panelLabel(a.pix[:], 32, 17, 6, "END", 0x10)
	case "exit":
		// Separate the irreversible decision from advancing one turn.
		a.rect(2, 2, 29, 13, 0x5B)
		a.line(5, 4, 5, 8, 0x30)
		a.dot(5, 10, 0x30)
		panelLabel(a.pix[:], 32, 9, 5, "ABORT", 0x10)
	}
	return a.pix
}

func stancePNG() []byte {
	im := image.NewPaletted(image.Rect(0, 0, 64, 16), originalPNGPalette())
	for i, kind := range []string{"kneel", "stand"} {
		p := controlButton(kind)
		for y := 0; y < 16; y++ {
			copy(im.Pix[y*64+i*32:y*64+(i+1)*32], p[y*32:(y+1)*32])
		}
	}
	var b bytes.Buffer
	if err := png.Encode(&b, im); err != nil {
		panic(err)
	}
	return b.Bytes()
}

func commandPanel() []byte {
	// BattlescapeState crops the bottom 56 rows of ICONS.PCK (SPK syntax).
	// Leave the dynamic name, rank, stat bars and ammo regions uncluttered.
	p := make([]byte, 320*56)
	rect := func(x0, y0, x1, y1 int, c byte) {
		for y := y0; y <= y1; y++ {
			for x := x0; x <= x1; x++ {
				p[y*320+x] = c
			}
		}
	}
	rect(0, 0, 319, 55, 0xB3)
	rect(1, 1, 318, 54, 0xD5)
	rect(1, 1, 318, 1, 0x46)
	for _, x := range []int{8, 280} {
		rect(x-2, 2, x+33, 53, 0x46)
		rect(x, 4, x+31, 51, 0xD9)
	}
	rows := [][]string{
		{"unit-up", "map-up", "map", "kit", "next", "layers", "turn"},
		{"unit-down", "map-down", "kneel", "center", "stop", "help", "exit"},
	}
	for row, kinds := range rows {
		for col, kind := range kinds {
			b := controlButton(kind)
			for y := 0; y < 16; y++ {
				x := (row*16+y)*320 + 48 + col*32
				copy(p[x:x+32], b[y*32:(y+1)*32])
			}
		}
	}
	// BattlescapeButton inverts each nonzero index p to 2*(color+3)-p.
	// Use a symmetric pair at the ends of the same ramp. Selected buttons
	// reverse light/dark without relying on hue. The gaps are not clickable.
	rect(48, 32, 106, 55, 0xBD)
	for i, label := range []string{"OFF", "SNAP", "AIM", "AUTO"} {
		x, y := 60+(i%2)*18, 33+(i/2)*12
		ink := byte(0x20)
		if i == 0 { // buttonReserveNone uses color 67, others 35
			ink = 0x40
		}
		rect(x, y, x+16, y+10, ink+12)
		rect(x, y, x+16, y, ink+8)
		rect(x, y+10, x+16, y+10, ink+10)
		panelLabel(p, 320, x+(17-(len(label)*4-1))/2, y+3, label, ink)
	}
	for _, x := range []int{49, 96} {
		rect(x, 33, x+9, 55, 0x2C)
		rect(x, 33, x+9, 33, 0x28)
		rect(x, 55, x+9, 55, 0x2A)
	}
	// The zero-TU control acts on right click. Light the right mouse button.
	rect(51, 36, 56, 44, 0x20)
	rect(52, 37, 55, 43, 0x2C)
	rect(54, 37, 55, 39, 0x20)
	rect(52, 40, 55, 40, 0x20)
	panelLabel(p, 320, 52, 47, "0", 0x20)
	// Reserve kneel is a toggle independent of the four reserve modes.
	rect(99, 38, 101, 40, 0x20)
	rect(99, 42, 100, 46, 0x20)
	rect(100, 43, 103, 43, 0x20)
	rect(100, 46, 103, 46, 0x20)
	rect(103, 46, 103, 49, 0x20)
	rect(99, 47, 99, 49, 0x20)
	rect(97, 49, 99, 49, 0x20)
	rect(108, 33, 271, 54, 0xD9)
	// SPK: 144 empty rows, then 56 rows of literal palette indices.
	out := []byte{255, 255, 0, 90, 254, 255, 0, 35}
	return append(out, p...)
}

// BLANKS is a native fallback resource, not a mission binding. Entry 0 is
// deliberately empty; entry 1 is the scorched floor used by stock fallback.
func blankTerrainFrame(n int) [spritePixels]byte {
	var a pixelArt
	if n == 1 {
		for y := 15; y <= 31; y++ {
			for x := 0; x < 32; x++ {
				if abs(x-16)+2*abs(y-23) <= 15 {
					c := byte(0x88)
					if (x*7+y*11)%13 == 0 {
						c = 0xB5
					}
					a.dot(x, y, c)
				}
			}
		}
	}
	return a.pix
}

func blankTerrainMCD() []byte {
	// Pinned MapDataSet.cpp: packed 62-byte records. The existing base LOFT
	// generator defines 0 as empty and 3 as full 16x16; use only those IDs.
	b := make([]byte, 2*62)
	b[32], b[39], b[40], b[41] = 1, 255, 255, 4 // blank/no floor
	floor := b[62:]
	for i := 0; i < 8; i++ {
		floor[i] = 1
	}
	floor[8] = 3 // bottom two-voxel floor layer
	floor[39], floor[40], floor[41], floor[42] = 4, 4, 4, 255
	return b
}

func nativeControls() map[string][]byte {
	r := map[string][]byte{"UFOGRAPH/ICONS.PCK": commandPanel(), "TERRAIN/BLANKS.MCD": blankTerrainMCD()}
	for _, s := range []struct {
		prefix string
		count  int
		draw   func(int) [spritePixels]byte
	}{
		{"GEOGRAPH/BASEBITS", 512, baseFrame},
		{"GEOGRAPH/INTICON", 512, craftFrame},
		{"UFOGRAPH/CURSOR", 512, cursorFrame},
		{"TERRAIN/BLANKS", 2, blankTerrainFrame},
	} {
		pck, tab := controlPCK(s.count, s.draw)
		r[s.prefix+".PCK"], r[s.prefix+".TAB"] = pck, tab
	}
	return r
}

// State::setStandardPalette copies a selected 16-color BACKPALS block over
// indices 224..239. Preserve our dark-blue ramp instead of replacing it with
// 16 black entries. All eight blocks share this conservative base for now.
func backgroundPalettes() []byte {
	pal := resourcePalette()
	out := make([]byte, 128*3)
	for i := 0; i < 8; i++ {
		copy(out[i*48:(i+1)*48], pal[224*3:240*3])
	}
	return out
}
