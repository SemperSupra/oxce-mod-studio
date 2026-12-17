package main

// Compact original 3x5 capitals, shared by stock graph, touch and turn controls.
var panelGlyphs = map[byte][5]byte{
	'A': {2, 5, 7, 5, 5}, 'B': {6, 5, 6, 5, 6},
	'C': {3, 4, 4, 4, 3}, 'D': {6, 5, 5, 5, 6},
	'E': {7, 4, 6, 4, 7}, 'G': {3, 4, 5, 5, 3},
	'I': {7, 2, 2, 2, 7}, 'L': {4, 4, 4, 4, 7},
	'M': {5, 7, 7, 5, 5}, 'N': {5, 7, 7, 7, 5},
	'O': {2, 5, 5, 5, 2}, 'R': {6, 5, 6, 5, 5},
	'T': {7, 2, 2, 2, 2}, 'U': {5, 5, 5, 5, 7},
	'V': {5, 5, 5, 5, 2}, 'Y': {5, 5, 2, 2, 2},
	'F': {7, 4, 6, 4, 4}, 'P': {6, 5, 6, 4, 4},
	'S': {3, 4, 2, 1, 6}, '0': {7, 5, 5, 5, 7},
	'Z': {7, 1, 2, 4, 7}, 'H': {5, 5, 7, 5, 5},
}

func panelLabel(p []byte, stride, x, y int, label string, ink byte) {
	for n := 0; n < len(label); n++ {
		g, ok := panelGlyphs[label[n]]
		if !ok {
			panic("undefined panel glyph: " + string(label[n]))
		}
		for row, bits := range g {
			for col := 0; col < 3; col++ {
				if bits&(4>>col) != 0 {
					p[(y+row)*stride+x+n*4+col] = ink
				}
			}
		}
	}
}
