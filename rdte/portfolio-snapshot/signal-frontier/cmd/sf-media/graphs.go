// Original graph navigation and quiet grid for the pinned stock GraphsState.
// The engine draws data lines, scales and titles after the background. Keep
// its exact plot coordinates while replacing the beveled decorative cells.
package main

func graphNavigation() []byte {
	const width = 320
	const height = 200
	p := make([]byte, width*height)
	for i := range p {
		p[i] = 0xE9
	}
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
	// GraphsState plots x=312-17*n, y=175-(value-lowerLimit)/units.
	// Native major divisions are 14 pixels. The stock background is blitted
	// over its beveled grid before the independent live data surfaces render.
	for x := 125; x <= 312; x += 17 {
		rect(x, 49, x, 175, 0xB4)
	}
	for y := 49; y <= 175; y += 14 {
		rect(125, y, 312, y, 0xB4)
	}
	rect(125, 49, 125, 175, 0xD6)
	rect(125, 175, 312, 175, 0xD6)
	// Surface::loadSpk: exactly 32000 literal words (one 320x200 frame).
	return append([]byte{254, 255, 0, 125}, p...)
}
