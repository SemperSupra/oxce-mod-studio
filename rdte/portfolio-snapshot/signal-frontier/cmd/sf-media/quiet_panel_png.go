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
	im := image.NewPaletted(image.Rect(0, 0, 320, 200), originalPNGPalette())
	copy(im.Pix, quietPanel(0))
	var out bytes.Buffer
	if err := png.Encode(&out, im); err != nil {
		panic(err)
	}
	return out.Bytes()
}
