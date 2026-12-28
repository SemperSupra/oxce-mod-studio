// Stock OpenXcom/OXCE routine-0 first-party sprites, source-only.
// The routine reads *parts*, not one whole humanoid copied into every slot.
// Frames 40..231 are 8 directions x [left-arm,right-arm,legs] x 8 walk phases.
package main

import "github.com/SemperSupra/oxce-mod-studio/signal-frontier/pkg/oxceasset"

const spriteWidth = 32
const spriteHeight = 40
const spritePixels = 32 * 40

const (
	spriteIvory   byte = 0x12
	spriteCyan    byte = 0x22
	spriteAmber   byte = 0x32
	spriteSteel   byte = 0x42
	spriteRed     byte = 0x52
	spriteViolet  byte = 0x62
	spriteBronze  byte = 0x72
	spriteOutline byte = 0xB2
	spriteShadow  byte = 0xD3
)

type pixelArt struct{ pix [spritePixels]byte }

func (a *pixelArt) dot(x, y int, c byte) {
	if x >= 0 && x < 32 && y >= 0 && y < 40 {
		a.pix[y*32+x] = c
	}
}
func (a *pixelArt) rect(x0, y0, x1, y1 int, c byte) {
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			a.dot(x, y, c)
		}
	}
}
func (a *pixelArt) ellipse(cx, cy, rx, ry int, c byte) {
	if rx <= 0 || ry <= 0 {
		return
	}
	for y := cy - ry; y <= cy+ry; y++ {
		for x := cx - rx; x <= cx+rx; x++ {
			dx, dy := x-cx, y-cy
			if dx*dx*ry*ry+dy*dy*rx*rx <= rx*rx*ry*ry {
				a.dot(x, y, c)
			}
		}
	}
}
func (a *pixelArt) line(x0, y0, x1, y1 int, c byte) {
	dx, dy := abs(x1-x0), -abs(y1-y0)
	sx, sy := 1, 1
	if x0 > x1 {
		sx = -1
	}
	if y0 > y1 {
		sy = -1
	}
	err := dx + dy
	for {
		a.dot(x0, y0, c)
		if x0 == x1 && y0 == y1 {
			break
		}
		e2 := 2 * err
		if e2 >= dy {
			err += dy
			x0 += sx
		}
		if e2 <= dx {
			err += dx
			y0 += sy
		}
	}
}
func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func (a *pixelArt) contour() {
	// One-pixel dark contour around only actually occupied source pixels.
	old := a.pix
	for y := 1; y < 39; y++ {
		for x := 1; x < 31; x++ {
			if old[y*32+x] != 0 {
				continue
			}
			if old[y*32+x-1] != 0 || old[y*32+x+1] != 0 || old[(y-1)*32+x] != 0 || old[(y+1)*32+x] != 0 {
				a.dot(x, y, spriteOutline)
			}
		}
	}
}

var facingX = [8]int{0, 2, 4, 3, 0, -3, -4, -2}
var stepX = [8]int{-3, -2, -1, 1, 3, 2, 1, -1}
var stepY = [8]int{0, -1, -2, -1, 0, 1, 2, 1}

func surveyPart(part, dir, phase int) [spritePixels]byte {
	var a pixelArt
	dir = dir % 8
	dx := facingX[dir]
	walk := part == 6 || part == 7 || part == 8
	switch part {
	case 1, 6, 9, 12: // left arm (walking/idle/two-handed)
		sx, sy := 10+dx/2, 17
		if walk {
			sx += stepX[phase] / 2
			sy += stepY[phase]
		}
		if part == 12 {
			sx += 3
			sy -= 2
		}
		a.line(sx, sy, sx-1, 25+stepY[phase]/2, spriteOutline)
		a.rect(sx-2, sy, sx+1, sy+6, spriteSteel)
		a.rect(sx-1, sy+6, sx, sy+8, spriteIvory)
		a.dot(sx, sy+3, spriteCyan)
	case 2, 7, 10, 11, 13: // right arm (aiming/one hand/two hand)
		sx, sy := 22+dx/2, 17
		if walk {
			sx -= stepX[phase] / 2
			sy -= stepY[phase]
		}
		if part == 13 {
			sx -= 3
			sy -= 3
		}
		if part == 11 {
			sx -= 2
		}
		a.line(sx, sy, sx+1, 25-stepY[phase]/2, spriteOutline)
		a.rect(sx-1, sy, sx+2, sy+6, spriteSteel)
		a.rect(sx, sy+6, sx+1, sy+8, spriteIvory)
		a.dot(sx, sy+3, spriteAmber)
	case 3, 4, 5, 8, 14: // idle/kneel/float/walking legs
		if part == 14 {
			a.ellipse(16, 28, 6, 2, spriteCyan)
			break
		}
		if part == 4 { // kneeling genuinely shorter and asymmetric
			a.rect(12, 23, 16, 30, spriteSteel)
			a.rect(17, 23, 21, 29, spriteSteel)
			a.rect(9, 30, 16, 32, spriteShadow)
			a.rect(17, 28, 24, 30, spriteIvory)
			break
		}
		lx, rx, ly, ry := 13, 20, 36, 36
		if part == 8 {
			lx += stepX[phase]
			rx -= stepX[phase]
			ly += stepY[phase]
			ry -= stepY[phase]
		}
		// Anatomically separate knees and directional boots (not translated full bodies).
		a.line(13, 23, lx, ly-2, spriteSteel)
		a.line(20, 23, rx, ry-2, spriteSteel)
		a.line(14, 23, lx+1, ly-2, spriteIvory)
		a.line(21, 23, rx+1, ry-2, spriteIvory)
		a.rect(lx-3, ly-2, lx+2, ly, spriteShadow)
		a.rect(rx-2, ry-2, rx+3, ry, spriteShadow)
		if dir == 2 || dir == 3 {
			a.dot(lx+2, ly, spriteAmber)
		}
		if dir == 6 || dir == 7 {
			a.dot(rx-2, ry, spriteAmber)
		}
	case 0: // first-party expedition suit: ivory armor, ochre technical plate
		neck := 16 + dx/2
		// Ivory pressure helmet with an independently readable lower seal.
		a.ellipse(neck, 8, 5, 5, spriteOutline)
		a.ellipse(neck, 8, 4, 4, spriteIvory)
		a.line(neck-3, 12, neck+3, 12, spriteShadow)
		// Tapered shoulder outline, warm ceramic plates and inset signal harness.
		a.rect(10+dx/2, 14, 22+dx/2, 19, spriteOutline)
		a.rect(11+dx/2, 15, 21+dx/2, 22, spriteIvory)
		a.rect(13+dx/2, 15, 19+dx/2, 20, spriteBronze)
		a.rect(14+dx/2, 17, 18+dx/2, 19, spriteAmber)
		a.line(12+dx/2, 16, 12+dx/2, 21, spriteShadow)
		a.line(20+dx/2, 16, 20+dx/2, 21, spriteShadow)
		a.rect(12+dx/2, 22, 20+dx/2, 23, spriteShadow)
		a.rect(14+dx/2, 23, 18+dx/2, 24, spriteBronze)
		// Direction-dependent optical geometry is more than a change of color.
		switch dir {
		case 0, 1, 7: // aft pack, radio spine and asymmetrical antenna
			a.rect(9+dx/2, 14, 12+dx/2, 23, spriteOutline)
			a.rect(10+dx/2, 15, 11+dx/2, 21, spriteSteel)
			a.line(9+dx/2, 14, 7+dx/2, 7, spriteCyan)
		case 2, 6: // side-profile visor with opposite equipment placement
			x := neck + 5
			if dir == 6 {
				x = neck - 5
			}
			a.line(neck, 8, x, 9, spriteCyan)
			a.rect(x-1, 17, x+1, 21, spriteAmber)
		default: // front-facing narrow protected visor and recorder
			a.rect(neck-3, 7, neck+3, 9, spriteCyan)
			a.dot(neck+2, 10, spriteAmber)
		}
		a.dot(16+dx/2, 20, spriteCyan)
		// A facing changes the shoulder silhouette, not only light placement.
		switch dir {
		case 0:
			a.line(8, 13, 6, 5, spriteCyan)
		case 1:
			a.line(10, 13, 7, 7, spriteCyan)
		case 2:
			a.rect(23, 15, 25, 17, spriteSteel)
		case 3:
			a.rect(23, 18, 25, 20, spriteAmber)
		case 4:
			a.rect(13, 12, 18, 13, spriteBronze)
		case 5:
			a.rect(7, 18, 9, 20, spriteAmber)
		case 6:
			a.rect(6, 15, 8, 17, spriteSteel)
		case 7:
			a.line(23, 13, 27, 8, spriteCyan)
		}
	case 15: // 3 collapse stages, preserve individual body shape and not a walk pose
		a.ellipse(16+phase*2, 31+phase, 7+phase, 3, spriteSteel)
		a.ellipse(12-phase, 30+phase, 3, 3, spriteIvory)
		a.line(20, 32, 26, 33+phase, spriteCyan)
	}
	a.contour()
	return a.pix
}

func probePart(part, dir, phase int) [spritePixels]byte {
	var a pixelArt
	dx := facingX[dir%8]
	switch part {
	case 0: // central armored probe shell
		a.ellipse(16, 18, 8+abs(dx)/2, 8, spriteOutline)
		a.ellipse(16, 18, 7+abs(dx)/2, 7, spriteSteel)
		a.ellipse(16+dx, 16, 4, 3, spriteCyan)
		a.dot(16+dx, 16, spriteIvory)
		a.line(16, 9, 16+dx, 5, spriteViolet)
		if dir%2 == 0 {
			a.line(16, 10, 17+dx, 7, spriteAmber)
		}
	case 1, 6, 9, 12: // left scanner vane
		x := 6 + dx
		if part == 6 {
			x += stepX[phase] / 2
		}
		a.line(x, 14, x+4, 18, spriteOutline)
		a.line(x, 15, x+5, 19, spriteViolet)
		a.rect(x, 13, x+1, 16, spriteSteel)
	case 2, 7, 10, 11, 13: // right scanner vane
		x := 26 + dx
		if part == 7 {
			x -= stepX[phase] / 2
		}
		// The 1px contour must not touch the rightmost native sprite column.
		if x > 28 {
			x = 28
		}
		a.line(x, 14, x-4, 18, spriteOutline)
		a.line(x, 15, x-5, 19, spriteCyan)
		a.rect(x-1, 13, x, 16, spriteSteel)
	case 3, 4, 5, 8, 14: // hovering stand + non-humanoid propulsion phase
		shift := 0
		if part == 8 {
			shift = stepY[phase]
		}
		a.rect(12, 24+shift, 20, 26+shift, spriteSteel)
		a.ellipse(16, 28+shift, 7, 2, spriteViolet)
		a.dot(13+dx/2, 29+shift, spriteCyan)
		if part == 8 {
			// Physical maneuvering cue: eight distinct directed nozzle/jet
			// shapes. Unlike a global bob, these show intentional thrust.
			// The glow is within the original native 32x40 guard band.
			jetX := [8]int{-3, -2, -1, 0, 1, 2, 3, 2}[phase] + dx/2
			jetLen := [8]int{1, 2, 3, 4, 3, 2, 1, 0}[phase]
			baseY := 30 + shift
			if jetLen > 0 {
				a.line(16+jetX, baseY, 16+jetX, baseY+jetLen, spriteCyan)
				a.dot(15+jetX, baseY+jetLen, spriteViolet)
			} else {
				a.dot(16+jetX, baseY, spriteAmber)
			}
		}
		if part == 4 {
			a.rect(13, 24, 18, 25, spriteSteel)
		}
	case 15: // disabled/collapsed probe shell
		a.ellipse(16, 32+phase, 9, 3, spriteSteel)
		// Broken, dim strip on the collapse frames only.
		for x := 11; x <= 21; x++ {
			ink := byte(0x69)
			if (x+2*phase)%4 == 3 {
				ink = spriteOutline
			}
			a.dot(x, 32, ink)
		}
	}
	a.contour()
	return a.pix
}

func equipmentPart(kind string, frame int) [spritePixels]byte {
	var a pixelArt
	// Only M0-assigned tool/cell/shell slots may contain original item pixels.
	// Unclaimed stock and future-mod slots must not be painted by default.
	if frame < 120 || frame >= 144 {
		return a.pix
	}
	dir := frame % 8
	variant := 0 // survey instrument
	if frame >= 128 && frame < 136 {
		variant = 1
	} // power cell
	if frame >= 136 && frame < 144 {
		variant = 2
	} // evidence shell
	switch kind {
	case "handob":
		cx, cy := 16, 20
		switch variant {
		case 0:
			// Eight-facing sensor wand with visible emitting tip.
			vx := [8]int{0, 3, 5, 4, 0, -4, -5, -3}[dir]
			vy := [8]int{-10, -8, -4, 3, 10, 3, -4, -8}[dir]
			a.line(cx, cy, cx+vx, cy+vy, spriteOutline)
			a.line(cx+1, cy, cx+vx, cy+vy, spriteSteel)
			a.ellipse(cx+vx, cy+vy, 2, 2, spriteCyan)
			a.dot(cx+vx, cy+vy, spriteIvory)
			a.rect(cx-2, cy+1, cx+2, cy+4, spriteBronze)
		case 1:
			// Compact amber power cell, not another generic scanner.
			a.rect(12, 15, 19, 24, spriteOutline)
			a.rect(13, 16, 18, 23, spriteAmber)
			a.rect(14, 14, 17, 16, spriteSteel)
			a.line(15, 18, 15, 21, spriteIvory)
		case 2:
			// Sealed evidence shell, oval rather than a mechanical power pack.
			a.ellipse(cx, cy, 5, 8, spriteOutline)
			a.ellipse(cx, cy, 4, 7, spriteIvory)
			a.rect(cx-2, cy-2, cx+2, cy, spriteViolet)
			a.dot(cx, cy-1, spriteCyan)
		}
	case "bigobs":
		// Inventory.cpp uses the slot origin directly. Stock OXCE centers
		// this same 16x16 footprint in each 32x48 hand and while dragging.
		// Keep the one-pixel contour inside the slot too.
		switch variant {
		case 0:
			a.rect(2, 5, 13, 10, spriteOutline)
			a.rect(3, 6, 12, 9, spriteSteel)
			a.rect(5, 6, 10, 8, spriteCyan)
			a.rect(6, 3, 9, 5, spriteAmber)
			a.rect(6, 11, 9, 12, spriteBronze)
			a.dot(7, 7, spriteIvory)
		case 1:
			a.rect(5, 3, 10, 13, spriteOutline)
			a.rect(6, 4, 9, 12, spriteAmber)
			a.rect(6, 2, 9, 3, spriteSteel)
			a.rect(7, 6, 8, 9, spriteIvory)
		case 2:
			a.ellipse(7, 7, 5, 6, spriteOutline)
			a.ellipse(7, 7, 4, 5, spriteIvory)
			a.rect(5, 6, 9, 8, spriteViolet)
			a.rect(6, 4, 8, 4, spriteCyan)
		}
	case "floorob":
		a.ellipse(16, 30, 8, 3, spriteShadow)
		switch variant {
		case 0:
			a.rect(11, 24, 21, 29, spriteOutline)
			a.rect(12, 25, 20, 28, spriteSteel)
			a.rect(15, 25, 17, 27, spriteCyan)
			a.dot(16, 26, spriteIvory)
		case 1:
			a.rect(13, 23, 19, 29, spriteOutline)
			a.rect(14, 24, 18, 28, spriteAmber)
			a.rect(15, 22, 17, 24, spriteIvory)
		case 2:
			a.ellipse(16, 26, 5, 5, spriteOutline)
			a.ellipse(16, 26, 4, 4, spriteIvory)
			a.rect(14, 25, 18, 27, spriteViolet)
		}
	}
	a.contour()
	return a.pix
}

func artFrame(kind string, frame int) [spritePixels]byte {
	if kind == "handob" || kind == "bigobs" || kind == "floorob" {
		return equipmentPart(kind, frame)
	}
	if kind != "surveyor" && kind != "probe" {
		return [spritePixels]byte{}
	}
	part, dir, phase := -1, 0, 0
	switch {
	case frame < 8:
		part = 1
		dir = frame
	case frame < 16:
		part = 2
		dir = frame - 8
	case frame < 24:
		part = 3
		dir = frame - 16
	case frame < 32:
		part = 4
		dir = frame - 24
	case frame < 40:
		part = 0
		dir = frame - 32
	case frame < 232:
		block := (frame - 40) / 24
		dir = block
		local := (frame - 40) % 24
		phase = local % 8
		switch local / 8 {
		case 0:
			part = 6
		case 1:
			part = 7
		case 2:
			part = 8
		}
	case frame < 240:
		part = 10
		dir = frame - 232
	case frame < 248:
		part = 12
		dir = frame - 240
	case frame < 256:
		part = 11
		dir = frame - 248
	case frame < 264:
		part = 13
		dir = frame - 256
	case frame < 267:
		part = 15
		phase = frame - 264
	case frame < 275:
		part = 0
		dir = frame - 267 // female torso compatible
	case frame < 283:
		part = 14
		dir = frame - 275
	default:
		return [spritePixels]byte{} // reserved frame slots are transparent
	}
	if kind == "probe" {
		pixels := probePart(part, dir, phase)
		if part == 0 {
			// Both torso banks use the same aerial and sensor at every facing.
			for i, c := range pixels {
				if c == spriteCyan {
					pixels[i] = spriteRed
				}
			}
			for _, sign := range []int{-1, 1} {
				for y := 6; y < 14; y++ {
					x := 16 + sign*(8-(y-6)/2)
					pixels[y*spriteWidth+x] = spriteViolet
					if y < 8 {
						pixels[y*spriteWidth+x] = spriteIvory
					}
					pixels[y*spriteWidth+x-sign] = spriteOutline
				}
			}
			for _, offset := range []int{0, -1, 1, -spriteWidth, spriteWidth} {
				pixels[16*spriteWidth+16+offset] = 0x10
			}
		}
		return pixels
	}
	pixels := surveyPart(part, dir, phase)
	if part == 0 {
		// Dark crown separates the stock white selector from the helmet.
		// Leave glass, radio, lower seal and all transparent pixels alone.
		for y := 4; y <= 10; y++ {
			for x := 8; x <= 24; x++ {
				i := y*spriteWidth + x
				if pixels[i] == spriteIvory {
					pixels[i] = 0x45
					if y <= 7 {
						pixels[i] = 0x49
					}
				}
			}
		}
		// Side reflectors distinguish the helmet from deck shadows while
		// leaving the dark central crown available to the stock selector.
		neck := 16 + facingX[dir]/2
		for _, sign := range []int{-1, 1} {
			for y := 6; y <= 10; y++ {
				for offset := 4; offset >= 3; offset-- {
					i := y*spriteWidth + neck + sign*offset
					if pixels[i] == 0x49 || pixels[i] == 0x45 {
						pixels[i] = 0x40
						break
					}
				}
			}
		}
		// Alternate broad and split reflective tape on existing torso banks.
		tape := []int{15, 16, 17}
		if frame >= 267 {
			tape = []int{14, 18}
		}
		for _, x := range tape {
			i := 18*spriteWidth + x
			if pixels[i] == spriteAmber {
				pixels[i] = spriteIvory
			}
		}
	}
	return pixels
}

func spriteSet(kind string) ([]byte, []byte) {
	// Preserve the existing source frame size and dense byte identity in this
	// extraction. Compact migration and BIGOBS stock-height QA are separate.
	pck, tab, err := oxceasset.EncodePCK(spriteWidth, spriteHeight, 512, oxceasset.Dense, func(n int) []byte {
		frame := artFrame(kind, n)
		return frame[:]
	})
	if err != nil {
		panic(err)
	}
	return pck, tab
}
