package main

// Saved battles refer to the dataset name and record index. Never repurpose
// SFROOM 0..6. In particular, record 1 remains the original return floor even
// in legacy rooms. New field tiles reuse its art, without its START_POINT.
const (
	fieldFloor   = 7
	deckFloor    = 8
	deckVariants = 9
	northPanel   = deckFloor + deckVariants
	westPanel    = northPanel + 1
	accessPanel  = westPanel + 1
	startPad     = accessPanel + 1
	roomRecords  = startPad + 1
	// The access panel animates through four brightness steps. Step 2 is
	// the panel's original sprite; the other steps are appended after
	// every pre-existing frame so no existing sprite index ever moves.
	panelRampSteps = 4
	terrainFrames  = roomRecords - 1 + panelRampSteps - 1
)

func deckAxis(i, extent int) int {
	switch i {
	case 0:
		return 1
	case extent - 1:
		return 2
	}
	return 0
}

// One interior, four edges and four corners. Index by local MAP coordinates
// so the Responder's location on the mission map does not matter.
func deckRecord(x, y int) byte {
	// Only the four player nodes are valid for custom deployment. During
	// a mission any tile on this 10x10 deck supports withdrawal.
	for _, p := range craftPoints[:4] {
		if x == p.X && y == p.Y {
			return startPad
		}
	}
	return byte(deckFloor + deckAxis(x, width) + 3*deckAxis(y, length))
}

// panelStepFrame maps an access-panel brightness step (0 dimmest ..
// 3 brightest) to its PCK frame index. Step 2 reuses the original
// access-panel frame; steps 0, 1 and 3 are the appended frames.
var panelStepFrame = [panelRampSteps]int{
	roomRecords - 1, roomRecords, accessPanel - 1, roomRecords + 1,
}

// panelAppendedStep reports whether a PCK frame index is one of the
// appended access-panel brightness steps, and which step it draws.
func panelAppendedStep(frame int) (int, bool) {
	for step, f := range panelStepFrame {
		if f == frame && f != accessPanel-1 {
			return step, true
		}
	}
	return 0, false
}

func addExtractionRecords(mcd []byte) {
	original := mcd[mcdRecordSize : 2*mcdRecordSize]
	for id := fieldFloor; id < roomRecords; id++ {
		entry := mcd[id*mcdRecordSize : (id+1)*mcdRecordSize]
		if id >= northPanel && id <= accessPanel {
			// Reuse every wall or door property, including all LOFT references.
			source := (id - northPanel + 2) * mcdRecordSize
			copy(entry, mcd[source:source+mcdRecordSize])
		} else {
			copy(entry, original)
		}
		if id == fieldFloor {
			entry[59] = 0 // TILE, retaining the original floor's movement and geometry
			continue
		}
		for i := 0; i < 8; i++ {
			entry[i] = byte(id - 1)
		}
		if id == accessPanel {
			// Stock phase animation: the eight phase slots ping-pong
			// across the four brightness steps, each step dwelling for
			// exactly two phases — a calm pulse, never a blink. Every
			// other record keeps one sprite across all eight phases.
			for i, step := range [8]int{0, 1, 2, 3, 3, 2, 1, 0} {
				entry[i] = byte(panelStepFrame[step])
			}
		}
	}
}

// Iso axes at 32x16. Signed distances from center keep the two-tone rail
// on the extraction side of the seam. Light steel with a dark trim reads
// against the earth outside even with the bright signal-blue band shaded.
func deckArt(t *roomTile, variant int) {
	edge := func(coord, side int) int {
		switch side {
		case 1:
			return -coord
		case 2:
			return coord
		}
		return -16
	}
	for y := 16; y <= 30; y++ {
		for x := 2; x <= 30; x++ {
			if !roomDiamond(x, y) {
				continue
			}
			u, v := (x-16)+2*(y-23), 2*(y-23)-(x-16)
			rail := max(edge(u, variant%3), edge(v, variant/3))
			// A recessed non-slip seam on the interior, brighter leading bevel.
			c := byte(0xD7)
			switch {
			case rail >= 13:
				c = 0x11
			case rail >= 10:
				c = 0x21
			case rail >= 8:
				c = 0xBD
			case u <= -13 || v <= -13:
				c = 0x47
			case u >= 13 || v >= 13:
				c = 0xDA
			case v == -8 && u >= -6 && u <= 6:
				c = 0xD8
			case u == -8 && (v == -8 || v == 8):
				c = 0x45
			}
			t.dot(x, y, c)
		}
	}
	// Paired recessed studs clear of boots, amber pads and perimeter rails.
	for _, point := range [][2]int{{10, 21}, {22, 25}} {
		i := point[1]*roomW + point[0]
		switch t[i] {
		case 0xD7, 0xD8, 0x45:
			t[i] = 0x25
		}
	}
}

// Stock projects a craft over the existing walls. The old sprites paint a
// complete earth tile below each wall, hiding a correctly placed return strip.
// Fit each new upright to one 16x8 edge. Leave all floor pixels transparent.
func relayPanel(t *roomTile, id int) { relayPanelStep(t, id, 2) }

// relayPanelStep draws a relay panel upright at one access-panel brightness
// step (0 dimmest .. 3 brightest; step 2 reproduces the original panel art
// byte for byte). Only the lit window and its indicator line change tone:
// frame, border and face stay fixed so the animation reads as one lamp
// breathing. Tones stay inside the room's existing warm materials (high
// nibbles 3 and 2), one darkening low-nibble step apart, like every other
// SF tone; no new palette family is introduced.
func relayPanelStep(t *roomTile, id int, step int) {
	windowTone := [panelRampSteps]byte{0x33, 0x32, 0x31, 0x30}[step]
	lineTone := [panelRampSteps]byte{0x24, 0x23, 0x22, 0x21}[step]
	for s := 0; s < 16; s++ {
		x, foot := 16+s, 15+s/2
		face, cap := byte(0x46), byte(0x13)
		if id == westPanel {
			x = 15 - s
			face, cap = 0x49, 0x43
		}
		for h := 0; h <= 14; h++ {
			ink := face
			switch {
			case h == 14:
				ink = cap
			case h == 13:
				ink = 0x44
			case h == 0 || s == 0:
				ink = 0xBD
			case h == 1:
				ink = 0xB6
			case id == accessPanel && s >= 2 && s <= 13:
				switch {
				case s == 2 || s == 13 || h == 12:
					ink = 0x12
				case s >= 4 && s <= 6 && h >= 4 && h <= 9:
					ink = windowTone
				case h == 2:
					ink = lineTone
				default:
					ink = 0xDB
				}
			case s == 1:
				ink = 0x44
			case s >= 4 && s <= 12 && h >= 7 && h <= 9:
				ink = 0xBC
				if h == 7 {
					ink = 0xB4
				}
			case h == 3:
				ink = face + 1
			}
			// One interrupted status strip remains fixed as the window pulses.
			if id == accessPanel && h == 7 && s >= 8 && s <= 12 && ink == 0xDB {
				ink = 0xBD
				if s == 8 || s == 9 || s == 12 {
					ink = 0x34
				}
			}
			t.dot(x, foot-h, ink)
		}
	}
}

// A pair of amber brackets stays visible beside a standing surveyor.
// Keep the center quiet for the unit, its facing marker and floor items.
func deploymentPad(t *roomTile) {
	deckArt(t, 0)
	for _, sign := range []int{-1, 1} {
		for dy := -2; dy <= 2; dy++ {
			x := 16 + sign*(12-2*roomAbs(dy))
			t.dot(x, 23+dy, 0x31)
			t.dot(x-sign, 23+dy, 0x32)
			t.dot(x-2*sign, 23+dy, 0xBD)
		}
	}
}
