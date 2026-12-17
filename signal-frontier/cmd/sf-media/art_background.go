// Deterministic source-only scientific-noir diagnostic screens and raw assets.
// These are still placeholders; the stock engine / readable UI is unverified.
package main

func screen(w, h, phase int) []byte {
	result := make([]byte, w*h)
	if w <= 0 || h <= 0 {
		return result
	}
	cx, cy := w/2, h/2
	radius := w / 4
	if h/3 < radius {
		radius = h / 3
	}
	if radius < 4 {
		radius = 4
	}
	r2 := radius * radius
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			idx := byte(0xE9) // deep night blue, valid shade ramp
			if x%32 == 0 || y%32 == 0 {
				idx = 0xD8
			} // context grid
			if x == 0 || y == 0 || x == w-1 || y == h-1 {
				idx = 0xB1
			}
			dx, dy := x-cx, y-cy
			d2 := dx*dx + dy*dy
			// Sonar/signal rings, phase shifts their payload not every decoration.
			if abs(d2-r2) <= radius {
				idx = 0x24
			}
			if abs(d2-r2/4) <= radius/2 {
				idx = 0x42
			}
			if abs(dx) <= 1 && abs(dy) < radius {
				idx = 0x21
			}
			if abs(dy) <= 1 && abs(dx) < radius {
				idx = 0x21
			}
			// A restrained, bounded star pattern is readable at 1x and deterministic.
			if (x*37+y*61+phase*101)%997 == 0 {
				idx = 0x11
			}
			// Uncertainty / active source echo. Distinct across phase screens.
			nodeX := cx + ((phase * 17) % (maxInt(w/2, 1))) - w/4
			nodeY := cy + ((phase * 11) % (maxInt(h/3, 1))) - h/6
			if abs(x-nodeX) <= 2 && abs(y-nodeY) <= 2 {
				idx = 0x33
			}
			if abs(x-nodeX) <= 1 && abs(y-nodeY) <= 1 {
				idx = 0x31
			}
			// Lower registration strip, low contrast until controls are composited.
			if h >= 100 && y >= h-16 {
				idx = 0xD9
				if (x+phase*3)%31 < 2 {
					idx = 0x46
				}
			}
			result[y*w+x] = idx
		}
	}
	return result
}
func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// Administrative backgrounds use a quiet low-contrast technical panel, not
// the Geoscape reticle. The small edge registrations distinguish screen roles.
func baseBackdrop(role int) []byte {
	b := make([]byte, 320*200)
	for y := 0; y < 200; y++ {
		for x := 0; x < 320; x++ {
			c := byte(0xE9)
			if y%40 == 0 {
				c = 0xEA
			}
			if role == 3 && y >= 40 && y < 180 && x >= 166 && (x-166)%20 == 0 {
				c = 0xEA
			}
			if x < 3 || x >= 317 || y < 3 || y >= 197 {
				c = 0xB3
			}
			if x >= 5 && x < 5+role*5 && y >= 193 && y <= 195 {
				c = 0xD5
			}
			b[y*320+x] = c
		}
	}
	return b
}

// quietPanel keeps decoration outside the main content area, instead of
// letting the diagnostic radar reticle compete with stock text and controls.
// Role marks sit on the frame; no color-dependent player state is encoded.
func quietPanel(role int) []byte {
	const w, h = 320, 200
	b := make([]byte, w*h)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := byte(0xE9)
			if x < 2 || x >= w-2 || y < 2 || y >= h-2 {
				c = 0xB3
			} else if x == 2 || x == w-3 || y == 2 || y == h-3 {
				c = 0xD6
			}
			// Small, subdued edge registration only, not a content divider.
			if y == 1 && x >= 12 && x < 12+8*(role+1) {
				c = 0xD5
			}
			b[y*w+x] = c
		}
	}
	return b
}

func fillButtonChromePalette(b []byte, x0, y0, x1, y1 int, hi, face, lo byte) {
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			c := face
			if x == x0 || y == y0 {
				c = hi
			} else if x == x1 || y == y1 {
				c = lo
			}
			b[y*320+x] = c
		}
	}
}

func fillButtonChrome(b []byte, x0, y0, x1, y1 int) {
	fillButtonChromePalette(b, x0, y0, x1, y1, 0xB3, 0xD6, 0xE9)
}

func drawGlyph5x7(b []byte, x0, y0 int, rows [7]string, c byte) {
	for dy, row := range rows {
		for dx := 0; dx < len(row); dx++ {
			if row[dx] == '#' {
				b[(y0+dy)*320+(x0+dx)] = c
			}
		}
	}
}

// inventoryScreen adds visible top-right button chrome to TAC01.SCR matching
// InventoryState's OK (237,1 35x22), Prev (273,1 23x22), and Next (297,1 23x22).
// Uses PAL_BATTLESCAPE indices (0x05 black, 0xE9/0xEC/0xF0 slate, 0x10 ivory).
func inventoryScreen() []byte {
	b := make([]byte, 320*200)
	for i := range b {
		b[i] = 0x05
	}
	fillButtonChromePalette(b, 237, 1, 271, 22, 0xE9, 0xEC, 0xF0)
	fillButtonChromePalette(b, 273, 1, 295, 22, 0xE9, 0xEC, 0xF0)
	fillButtonChromePalette(b, 297, 1, 319, 22, 0xE9, 0xEC, 0xF0)
	drawGlyph5x7(b, 248, 8, [7]string{
		".###.",
		"#...#",
		"#...#",
		"#...#",
		"#...#",
		"#...#",
		".###.",
	}, 0x10)
	drawGlyph5x7(b, 255, 8, [7]string{
		"#...#",
		"#..#.",
		"#.#..",
		"##...",
		"#.#..",
		"#..#.",
		"#...#",
	}, 0x10)
	drawGlyph5x7(b, 282, 8, [7]string{
		"...#.",
		"..##.",
		".###.",
		"####.",
		".###.",
		"..##.",
		"...#.",
	}, 0x10)
	drawGlyph5x7(b, 306, 8, [7]string{
		".#...",
		".##..",
		".###.",
		".####",
		".###.",
		".##..",
		".#...",
	}, 0x10)
	// Surface::loadSpk: exactly 32000 literal words (one 320x200 frame).
	return append([]byte{254, 255, 0, 125}, b...)
}

// geoscapeBorder adds bottom-right globe rotation/zoom button affordances to
// GEOBORD.SCR aligned with GeoscapeState's InteractiveSurface hitboxes.
func geoscapeBorder() []byte {
	b := screen(320, 200, 5)
	fillButtonChrome(b, 259, 176, 270, 185) // Rotate Left
	fillButtonChrome(b, 283, 176, 294, 185) // Rotate Right
	fillButtonChrome(b, 271, 162, 283, 173) // Rotate Up
	fillButtonChrome(b, 271, 187, 283, 198) // Rotate Down
	fillButtonChrome(b, 295, 156, 317, 178) // Zoom In
	fillButtonChrome(b, 300, 182, 312, 198) // Zoom Out
	drawGlyph5x7(b, 263, 177, [7]string{"...#.", "..##.", ".###.", "####.", ".###.", "..##.", "...#."}, 0x10)
	drawGlyph5x7(b, 286, 177, [7]string{".#...", ".##..", ".###.", ".####", ".###.", ".##..", ".#..."}, 0x10)
	drawGlyph5x7(b, 275, 164, [7]string{"..#..", ".###.", "#####", ".....", ".....", ".....", "....."}, 0x10)
	drawGlyph5x7(b, 275, 190, [7]string{".....", ".....", ".....", ".....", "#####", ".###.", "..#.."}, 0x10)
	drawGlyph5x7(b, 304, 164, [7]string{"..#..", "..#..", "#####", "..#..", "..#..", ".....", "....."}, 0x10)
	drawGlyph5x7(b, 304, 187, [7]string{".....", ".....", "#####", ".....", ".....", ".....", "....."}, 0x10)
	return b
}
