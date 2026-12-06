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
	return listPanelPNG(image.Rect(8,40,296,168))
}

// TransferItemsState uses a different stock list rectangle, 287x128
// at (8,44). Reuse the qualified indexed panel treatment without
// touching the shared palette, headings or controls.
func transferPanelPNG() []byte {
	bounds := image.Rect(8,44,295,172)
	pixels := listPanelPixels(bounds)
	// Reserve the stock two-pixel left text margin as a luminance rail.
	// The native hover operation changes index 30 to 20; the rest of the
	// readable field remains unchanged. This is pointer state, not focus.
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Min.X+2; x++ {
			pixels[y*320+x] = 0x1E
		}
	}
	return panelPNG(pixels)
}

func listPanelPNG(bounds image.Rectangle) []byte {
	return panelPNG(listPanelPixels(bounds))
}

func listPanelPixels(bounds image.Rectangle) []byte {
	pixels := quietPanel(0)
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			pixels[y*320+x] = 0xBD
		}
	}
	return pixels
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
