// Original Signal Frontier 6-bit indexed color ramps. Palette index zero is
// transparent in PNG/PCK media; index 15 is the native shade-overflow fallback.
// This is a source-generation contract, not native OXCE screenshot evidence.
package main

import (
	"image/color"
)

// Every high nibble is a material/semantic color and every low nibble is
// increasing darkness.  The player can distinguish states by shape as well
// as color. The stock battlescape loader will override group 15 with greys.
var artRampHeads = [16][3]byte{
	{0, 0, 0},    // 0: reserved transparent / overflow black sentinel
	{62, 60, 53}, // 1: expedition ivory
	{12, 55, 62}, // 2: signal cyan
	{62, 44, 17}, // 3: uncertainty amber
	{31, 43, 57}, // 4: cool steel
	{62, 20, 22}, // 5: threat red
	{43, 30, 60}, // 6: anomalous violet
	{53, 38, 24}, // 7: bronze
	{51, 42, 30}, // 8: sand/soil
	{33, 43, 24}, // 9: foliage
	{19, 47, 37}, // A: medical teal
	{17, 23, 28}, // B: outlines and machine cavities
	{52, 53, 51}, // C: warm UI neutral
	{29, 35, 43}, // D: deep shadow blue
	{21, 33, 51}, // E: night observation blue
	{55, 56, 55}, // F: neutral greys, stock battlescape may replace
}

func resourcePalette() []byte {
	// Stock OXCE Palette::palOffset advances by 768 RGB6 bytes plus six
	// separator bytes. Keep each separator zero and preserve authored colors.
	result := make([]byte, 5*(256*3+6))
	for bank := 0; bank < 5; bank++ {
		for group := 0; group < 16; group++ {
			hi := artRampHeads[group]
			for shade := 0; shade < 16; shade++ {
				index := bank*(256*3+6) + (group*16+shade)*3
				if group == 0 {
					continue
				} // includes index15 dark fallback
				for channel := 0; channel < 3; channel++ {
					// Never brighten when StandardShade adds a nonnegative shade.
					// Retains a little hue as the material approaches deep black.
					result[index+channel] = byte((int(hi[channel])*(15-shade) + 7) / 15)
				}
			}
		}
	}
	// Classic UFO strategic UI bevel and text shades in Geoscape and Basescape.
	copy(result[134*3:144*3], []byte{25, 51, 47, 15, 41, 36, 7, 32, 25, 2, 22, 16, 0, 13, 8, 42, 47, 20, 32, 38, 14, 24, 30, 10, 16, 21, 6, 9, 13, 3})
	copy(result[774+134*3:774+144*3], result[134*3:144*3])
	// GraphsState uses the separate PAL_GRAPHS bank. Preserve the same UI
	// shades there and make its first hardcoded series (index 13) visible.
	copy(result[2*774+134*3:2*774+144*3], result[134*3:144*3])
	copy(result[2*774+13*3:2*774+14*3], []byte{62, 60, 53})
	// Stock fonts add 1 and 2 for the strokes, 4 and 5 for their edge.
	// Only the strategic screens use these labels. Keep transparent zero,
	// overflow black at 15, every material ramp and the ocean (192..223).
	for _, bank := range []int{0, 1, 3} {
		start := bank * 774
		copy(result[start+2*3:start+7*3], []byte{62, 60, 53, 56, 55, 51, 30, 35, 38, 6, 9, 13, 4, 6, 9})
		copy(result[start+8*3:start+13*3], []byte{62, 48, 23, 58, 42, 16, 29, 22, 16, 6, 9, 13, 4, 6, 9})
	}
	return result
}

func artPixelIndex(raw byte) byte {
	// Existing six-color source drawings carry semantic roles 1..5;
	// preserve their geometry but place pixels into separate OXCE shade banks.
	if raw == 0 {
		return 0
	}
	if raw <= 5 {
		return raw << 4
	}
	return raw
}

func originalPNGPalette() color.Palette {
	dac := resourcePalette()
	result := make(color.Palette, 256)
	for idx := 0; idx < 256; idx++ {
		alpha := uint8(255)
		if idx == 0 {
			alpha = 0
		}
		result[idx] = color.RGBA{R: dac[idx*3] * 4, G: dac[idx*3+1] * 4, B: dac[idx*3+2] * 4, A: alpha}
	}
	return result
}
