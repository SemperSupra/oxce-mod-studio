// Original graph navigation artwork for the pinned stock GraphsState.
// The engine draws graph lines, scales and titles; only its seven top-row
// hit areas receive pixels here. No game state or engine behavior changes.
package main

func graphNavigation() []byte {
	const width = 320
	const height = 24
	p := make([]byte, width*height)
	rect := func(x0, y0, x1, y1 int, c byte) {
		for y := y0; y <= y1; y++ {
			for x := x0; x <= x1; x++ {
				p[y*width+x] = c
			}
		}
	}
	// Compact original 3x5 capitals, centered inside 32-pixel native buttons.
	glyphs := map[byte][5]byte{
		'A': {2, 5, 7, 5, 5}, 'B': {6, 5, 6, 5, 6},
		'C': {3, 4, 4, 4, 3}, 'D': {6, 5, 5, 5, 6},
		'E': {7, 4, 6, 4, 7}, 'G': {3, 4, 5, 5, 3},
		'I': {7, 2, 2, 2, 7}, 'L': {4, 4, 4, 4, 7},
		'M': {5, 7, 7, 5, 5}, 'N': {5, 7, 7, 7, 5},
		'O': {2, 5, 5, 5, 2}, 'R': {6, 5, 6, 5, 5},
		'T': {7, 2, 2, 2, 2}, 'U': {5, 5, 5, 5, 7},
		'V': {5, 5, 5, 5, 2}, 'Y': {5, 5, 2, 2, 2},
		'Z': {7, 1, 2, 4, 7},
	}
	labels := [][2]string{{"ARRAY", "ZONE"}, {"ARRAY", "GOV"}, {"TEAM", "ZONE"}, {"TEAM", "GOV"}, {"INCOME", ""}, {"BUDGET", ""}, {"GLOBE", ""}}
	for i, lines := range labels {
		x0 := 96 + i*32
		rect(x0, 0, x0+31, 23, 0xD4)
		rect(x0+1, 1, x0+30, 22, 0xB4)
		rect(x0+2, 2, x0+29, 21, 0xD9)
		for line, label := range lines {
			y0 := 5 + line*9
			if lines[1] == "" {
				y0 = 9
			}
			x := x0 + (32-(len(label)*4-1))/2
			for n := 0; n < len(label); n++ {
				g, ok := glyphs[label[n]]
				if !ok {
					panic("graph navigation glyph is undefined")
				}
				for y, bits := range g {
					for col := 0; col < 3; col++ {
						if bits&(1<<uint(2-col)) != 0 {
							p[(y0+y)*width+x+n*4+col] = 0x12
						}
					}
				}
			}
		}
	}
	// Surface::loadSpk: 3840 literal words followed by 28160 transparent
	// words. Transparent space preserves the graph grid drawn by the engine.
	out := append([]byte{254, 255, 0, 15}, p...)
	return append(out, 255, 255, 0, 110)
}
