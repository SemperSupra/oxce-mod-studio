package main

// Signal Frontier room material pixels. Source-only: real MCD/LOFT collision,
// tile layering, stock-OXCE rendering and player legibility remain unverified.
// Each 32x40 PCK sprite is a native indexed layer. Index 0 is transparent;
// high nibble encodes a material shared with original SF palette, low nibble
// encodes a monotonically darkening stock StandardShade-compatible tone.
// No random/position-specific noise: tile boundaries and room repetition stay
// deliberate. The seven MCD tile identities must never be reordered.

const roomW, roomH = 32, 40

type roomTile [roomW * roomH]byte

func (t *roomTile) dot(x, y int, c byte) {
	if x >= 0 && x < roomW && y >= 0 && y < roomH {
		t[y*roomW+x] = c
	}
}
func (t *roomTile) stroke(x0, y0, x1, y1 int, c byte) {
	dx, dy := roomAbs(x1-x0), -roomAbs(y1-y0)
	sx, sy := 1, 1
	if x0 > x1 {
		sx = -1
	}
	if y0 > y1 {
		sy = -1
	}
	e := dx + dy
	for {
		t.dot(x0, y0, c)
		if x0 == x1 && y0 == y1 {
			break
		}
		z := 2 * e
		if z >= dy {
			e += dy
			x0 += sx
		}
		if z <= dx {
			e += dx
			y0 += sy
		}
	}
}
func (t *roomTile) box(x0, y0, x1, y1 int, c byte) {
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			t.dot(x, y, c)
		}
	}
}
func roomAbs(x int) int {
	if x < 0 {
		return -x
	}
	return x
}
func roomDiamond(x, y int) bool { return roomAbs(x-16)+2*roomAbs(y-23) < 15 }

// Consistent 1x isometric floor; periodic seam marks line up across repeated
// tiles, instead of independently per-tile random texels.
func roomFloor(t *roomTile) {
	for y := 0; y < roomH; y++ {
		for x := 0; x < roomW; x++ {
			if !roomDiamond(x, y) {
				continue
			}
			dx := roomAbs(x - 16)
			dy := roomAbs(y - 23)
			c := byte(0x86) // worn sand/soil, darker than steel suit
			if (x+y)%8 == 0 {
				c = 0x84
			}
			if (x+2*y)%12 == 0 {
				c = 0x89
			}
			if dx+2*dy >= 13 {
				c = 0x88
			} // continuous low-contrast earth bevel; no blue-gray checkerboard
			if x == 16 && y >= 13 && y <= 25 {
				c = 0x78
			} // low key central join
			if x%10 == 0 && y%7 == 0 {
				c = 0x42
			} // three cool steel rivets per tile, rather than noisy edge bevels
			t.dot(x, y, c)
		}
	}
}

func roomWall(t *roomTile, north, door bool) {
	// Wall is a vertical panel above the diamond footprint, with a visible
	// lower base. The 2D wall panel does NOT certify the MCD voxel plane.
	roomFloor(t)
	if north {
		t.box(3, 2, 29, 19, 0xB4)
		t.box(4, 3, 28, 17, 0x45)
		t.stroke(3, 2, 29, 2, 0x12)
		t.stroke(3, 2, 3, 19, 0xB1)
		t.stroke(29, 2, 29, 19, 0xB9)
		t.stroke(4, 17, 28, 17, 0x73)
		for x := 8; x < 28; x += 8 {
			t.stroke(x, 3, x, 16, 0x49)
		}
		for x := 7; x < 28; x += 8 {
			t.dot(x, 5, 0x72)
			t.dot(x, 13, 0x72)
		}
	} else {
		t.box(2, 5, 17, 28, 0xB4)
		t.box(3, 6, 15, 26, 0x47)
		t.stroke(2, 5, 16, 5, 0x12)
		t.stroke(2, 5, 2, 27, 0xB1)
		t.stroke(16, 6, 16, 27, 0xB9)
		for y := 9; y < 26; y += 6 {
			t.stroke(4, y, 14, y, 0x4A)
		}
		t.stroke(2, 27, 17, 27, 0x73)
	}
	if door {
		// Door frame + dark aperture/amber access edge communicate a traversal
		// affordance by shape and contrast, not just cyan color.
		t.box(10, 4, 23, 18, 0xB1)
		t.box(12, 5, 21, 18, 0xD9)
		t.stroke(11, 4, 11, 19, 0x12)
		t.stroke(22, 4, 22, 19, 0x12)
		t.stroke(12, 5, 21, 5, 0x32)
		t.stroke(13, 17, 20, 17, 0x22)
		// Deliberately large access-control silhouette at native 1x, not
		// solely an amber hue change; actual engine door action remains held.
		t.box(18, 10, 21, 16, 0xB1) // dark mounting and grip recess
		t.box(19, 11, 21, 15, 0x31) // warm, raised access column
		t.stroke(18, 11, 18, 15, 0x12)
		t.dot(20, 14, 0x12)
	}
}
func roomCover(t *roomTile, solid bool) {
	roomFloor(t)
	if solid {
		t.box(9, 8, 23, 25, 0xB4)
		t.box(11, 10, 21, 23, 0x47)
		t.stroke(9, 8, 23, 8, 0x12)
		t.stroke(9, 8, 9, 25, 0xB1)
		t.stroke(23, 9, 23, 25, 0xB9)
		t.stroke(11, 18, 21, 18, 0x73)
		t.box(13, 11, 19, 14, 0xB8)
		t.stroke(13, 12, 19, 12, 0x22)
	} else {
		// Half cover deliberately lower in the 2D preview as MCD LOFT upper
		// layers are empty, but source preview does not prove line of sight.
		t.box(10, 18, 23, 28, 0xB4)
		t.box(12, 19, 21, 26, 0x75)
		t.stroke(10, 18, 23, 18, 0x12)
		t.stroke(10, 19, 10, 28, 0xB1)
		t.stroke(23, 19, 23, 28, 0xB9)
		// A warm three-bar hazard emblem reads as LOW cover at native 1x,
		// whereas the tall solid cover shows an upper cold vent.
		// Palette/signaling is redundant with the visibly shorter silhouette.
		t.stroke(13, 20, 20, 20, 0x32)
		t.stroke(13, 22, 20, 22, 0x32)
		t.stroke(13, 24, 20, 24, 0x32)
		t.box(15, 25, 17, 26, 0x42)
	}
}

func roomArtFrame(id int) roomTile {
	var tile roomTile
	switch id {
	case 0: // intentionally transparent MCD0
	case 1:
		roomFloor(&tile)
		// Suppress flecks only on open ground. Keep wall and cover bases intact.
		for i, c := range tile {
			if c == 0x84 || c == 0x89 {
				tile[i] = 0x86
			}
		}
	case 2:
		roomWall(&tile, true, false)
	case 3:
		roomWall(&tile, false, false)
	case 4:
		roomWall(&tile, true, true)
	case 5:
		roomCover(&tile, false)
	case 6:
		roomCover(&tile, true)
	default:
		if step, appended := panelAppendedStep(id); appended {
			// Appended access-panel brightness steps; the panel's
			// original frame stays the step-2 sprite (see extraction.go).
			relayPanelStep(&tile, accessPanel, step)
		} else if id == startPad-1 {
			deploymentPad(&tile)
		} else if id >= northPanel-1 && id < startPad-1 {
			relayPanel(&tile, id+1)
		} else if id >= deckFloor-1 && id < northPanel-1 {
			deckArt(&tile, id-(deckFloor-1))
			// Interrupt the cyan perimeter with paired ivory paint marks.
			if id >= 8 && id <= 15 {
				for i, pixel := range tile {
					x, y := i%roomW, i/roomW
					side := y == 20 || y == 21 || (y >= 24 && y <= 26)
					cap := y >= 17 && y <= 29 && (x == 11 || x == 12 || x == 19 || x == 20)
					if pixel == 0x21 && (side || cap) {
						tile[i] = 0x10
					}
				}
			}
		}
	}
	return tile
}
