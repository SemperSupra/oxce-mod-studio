package main

import (
	"bytes"
	"image"
	"image/png"
)

// quietPanelPNG lowers the existing original quiet panel to the indexed PNG
// format required by the stock slideshow loader. The SCR pixels and palette
// remain shared with the existing media generator.
func quietPanelPNG() []byte {
	return panelPNG(quietPanel(0))
}

// equipmentPanelPNG reserves a dark slate list field for the stock 288x128
// craft equipment list. Its hover operation lightens by ten palette indices;
// 0xBD becomes 0xB3 rather than the old saturated blue 0xE0. Preserve the
// existing frame, title, labels and button areas, with no baked-in language.
func equipmentPanelPNG() []byte {
	pixels := quietPanel(0)
	for y := 40; y < 168; y++ {
		for x := 8; x < 296; x++ {
			pixels[y*320+x] = 0xBD
		}
	}
	return panelPNG(pixels)
}

func panelPNG(pixels []byte) []byte {
	im := image.NewPaletted(image.Rect(0, 0, 320, 200), originalPNGPalette())
	copy(im.Pix, pixels)
	var out bytes.Buffer
	if err := png.Encode(&out, im); err != nil {
		panic(err)
	}
	return out.Bytes()
}
