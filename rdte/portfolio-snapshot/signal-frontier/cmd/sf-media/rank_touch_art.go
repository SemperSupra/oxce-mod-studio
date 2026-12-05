// Original Signal Frontier UI assets for the pinned stock frame identities.
// No engine changes. Art/source correctness does not certify tactical input.
package main

import (
	"bytes"
	"image"
	"image/png"
)

// Stock SoldierInfoState blits BASEBITS frames 42..47 in a 26x23 surface.
// Use one to six visible pips, not a hue-only rank distinction.
func rankBadge(a *pixelArt, rank int) {
	a.rect(3, 3, 22, 20, 0xB2)
	a.rect(4, 4, 21, 19, 0xD6)
	a.line(4, 4, 21, 4, 0x46)
	a.line(4, 4, 4, 19, 0x46)
	for i := 0; i <= rank; i++ {
		x, y := 6+5*(i%3), 14-7*(i/3)
		a.rect(x, y, x+3, y+3, 0x12)
		a.line(x, y+3, x+3, y+3, 0x34)
	}
}

// Stock TinyRanks is a 7x7 sheet in the same six-rank order.
func tinyRanksPNG() []byte {
	im := image.NewPaletted(image.Rect(0, 0, 42, 7), originalPNGPalette())
	for rank := 0; rank < 6; rank++ {
		for pip := 0; pip <= rank; pip++ {
			x, y := rank*7+1+2*(pip%3), 4-3*(pip/3)
			im.SetColorIndex(x, y, 0x12)
			im.SetColorIndex(x, y+1, 0x12)
		}
	}
	return encodeUIIndexed(im)
}

// Five stock controls: Ctrl, Alt, Shift, right mouse, middle mouse.
// Each has an inactive/active pair; pressed state adds a visible bottom
// indicator and shifts the lettering, so recognition is not hue-only.
var touchLabels = [5]string{"CTRL", "ALT", "SHIFT", "RMB", "MMB"}
var touchGlyphs = map[byte][5]byte{
	'A': {2, 5, 7, 5, 5}, 'B': {6, 5, 6, 5, 6},
	'C': {3, 4, 4, 4, 3}, 'F': {7, 4, 6, 4, 4},
	'H': {5, 5, 7, 5, 5}, 'I': {7, 2, 2, 2, 7},
	'L': {4, 4, 4, 4, 7}, 'M': {5, 7, 7, 5, 5},
	'R': {6, 5, 6, 5, 5}, 'S': {3, 4, 2, 1, 6},
	'T': {7, 2, 2, 2, 2},
}

func touchArtFrame(n int) [spritePixels]byte {
	var a pixelArt
	a.rect(0, 0, 31, 23, 0xB2)
	a.rect(1, 1, 30, 22, 0xD6)
	a.line(1, 1, 30, 1, 0x46)
	a.line(1, 1, 1, 22, 0x46)
	label := touchLabels[n/2]
	x := (32 - (len(label)*4 - 1)) / 2
	y := 8
	if n%2 == 1 {
		y++
		a.rect(8, 18, 23, 20, 0x32)
		a.line(8, 18, 23, 18, 0x12)
	}
	for i := 0; i < len(label); i++ {
		g, ok := touchGlyphs[label[i]]
		if !ok {
			panic("missing touch glyph")
		}
		for row, bits := range g {
			for col := 0; col < 3; col++ {
				if bits&(1<<uint(2-col)) != 0 {
					a.dot(x+4*i+col, y+row, 0x12)
				}
			}
		}
	}
	return a.pix
}

func touchControlsPNG() []byte {
	im := image.NewPaletted(image.Rect(0, 0, 320, 24), originalPNGPalette())
	for n := 0; n < 10; n++ {
		p := touchArtFrame(n)
		for y := 0; y < 24; y++ {
			copy(im.Pix[y*320+32*n:y*320+32*(n+1)], p[32*y:32*(y+1)])
		}
	}
	return encodeUIIndexed(im)
}

func encodeUIIndexed(im *image.Paletted) []byte {
	var b bytes.Buffer
	if err := png.Encode(&b, im); err != nil {
		panic(err)
	}
	return b.Bytes()
}
