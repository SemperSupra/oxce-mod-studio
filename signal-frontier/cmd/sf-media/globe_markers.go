// Original Signal Frontier globe markers for stock OXCE's nine 3x3 frames.
// Shape carries target type even when hue is unavailable. The engine blinks
// non-city markers by adding one to each opaque palette index.
package main

import (
	"bytes"
	"image"
	"image/png"
)

func globeMarkersPNG() []byte {
	// Frame identities follow the pinned stock target getMarker methods:
	// base, craft, flying/landed/crashed UFO, mission site, waypoint,
	// reserved alien-base slot, and city. A ruleset may select another frame
	// for an alien base; defining its artwork does not create an encounter.
	shapes := [9][3]byte{
		{7, 5, 7}, // outpost: hollow square
		{2, 7, 5}, // responder: chevron
		{2, 5, 2}, // flying contact: diamond
		{7, 2, 7}, // landed contact: grounded bar
		{5, 2, 5}, // crashed contact: diagonal cross
		{2, 7, 2}, // mission site: cardinal cross
		{5, 0, 5}, // waypoint: four corner brackets
		{7, 7, 7}, // reserved alien base: solid block
		{5, 7, 7}, // city: skyline
	}
	colors := [9]byte{0x20, 0x10, 0x50, 0x50, 0x50, 0x30, 0x30, 0x60, 0x10}
	im := image.NewPaletted(image.Rect(0, 0, 27, 3), palette)
	for frame, rows := range shapes {
		for y, bits := range rows {
			for x := 0; x < 3; x++ {
				if bits&(1<<uint(2-x)) != 0 {
					im.SetColorIndex(frame*3+x, y, colors[frame])
				}
			}
		}
	}
	var result bytes.Buffer
	if err := png.Encode(&result, im); err != nil {
		panic(err)
	}
	return result.Bytes()
}
