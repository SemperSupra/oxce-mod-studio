package main

import (
	"bytes"
	"image"
	"image/png"
	"testing"
)

func TestLossPanelStockFormat(t *testing.T) {
	data := quietPanelPNG()
	if len(data) < 26 || data[24] != 8 || data[25] != 3 {
		t.Fatal("stock slideshow needs an 8-bit indexed PNG")
	}
	decoded, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	im, ok := decoded.(*image.Paletted)
	if !ok || im.Bounds() != image.Rect(0, 0, 320, 200) {
		t.Fatal("invalid native slide surface")
	}
	_, _, _, alpha := im.Palette[0].RGBA()
	if alpha != 0 {
		t.Fatal("stock transparent sentinel must remain index 0")
	}
	for _, value := range im.Pix {
		if value == 0 {
			t.Fatal("slide background must be opaque")
		}
	}
	if !bytes.Equal(outputs()["multiplayer/sf-expedition-ended.png"], data) {
		t.Fatal("loss scene is not emitted by the existing media pipeline")
	}
}
