package main

// Inventory uses a full-screen overlay. Keep the suit between pack and hands,
// above Ground, clear of the item caption and the last belt slot (x=144).
// Shaded steel, an ivory pressure helmet and a cyan visor match the field unit.
func paperdollPixel(x, y int) byte {
	d := abs(x - 160)
	if d > 24 || y < 22 || y > 128 {
		return 0
	}
	// Key light from the upper left. The two sides share a cut, not a value.
	shade := byte(0)
	if x > 160 {
		shade = 2
	}
	const seal, rim, lamp, brass = 0xD9, 0x43, 0x20, 0x31
	if y <= 44 && d <= 11 {
		// Visor sits under the brow, between the two receiver housings.
		if y >= 29 && y <= 38 && d <= 9 && d+abs(y-33) <= 12 {
			switch {
			case y == 29 || y >= 37 || d == 9:
				return 0xBB
			case y == 30 || y == 31 && d > 6:
				return 0x24
			case y == 32 && x >= 154 && x <= 157:
				return 0x10
			case y <= 33:
				return lamp
			case y == 34 && d < 6:
				return 0x23
			default:
				return 0x2A
			}
		}
		if d >= 10 && y >= 31 && y <= 37 {
			if y == 32 || y == 33 {
				return brass
			}
			return rim + shade
		}
		if d <= 10 && d+abs(y-33) <= 15 {
			switch {
			case y >= 43 || y >= 40 && d >= 6:
				return seal
			case y >= 40 && d <= 3:
				return 0x45
			case y == 28 || d >= 9 || y >= 38:
				return 0x15 + shade
			case y <= 24 && d < 4:
				return 0x10
			default:
				return 0x11 + shade
			}
		}
	}
	// Receiver mast and the shoulder pack are behind the collar.
	if x == 176 && y >= 32 && y < 44 {
		if y < 35 {
			return brass
		}
		return 0x44
	}
	if y < 44 {
		return 0
	}
	if y <= 48 && d <= 8 {
		if y == 46 {
			return 0x12
		}
		return seal
	}
	if y >= 44 && y <= 55 && d >= 9 && d <= 16 {
		if y == 45 || d == 16 {
			return 0x45
		}
		return seal
	}
	// Pauldrons, elbow seals, gauntlets and gloves.
	if d >= 14 && y <= 91 {
		switch {
		case y >= 49 && y <= 60 && d <= 22 && d-y <= -31:
			if y >= 58 {
				return 0x46 + shade
			}
			if y >= 54 && y <= 55 && x < 160 {
				return brass
			}
			if d == 22 || y == 57 {
				return 0x16 + shade
			}
			return 0x11 + shade
		case y >= 60 && y <= 71 && d >= 15 && d <= 21:
			if y >= 68 || d == 15 {
				return seal
			}
			return 0x43 + shade
		case y >= 72 && y <= 83 && d >= 16 && d <= 23:
			if y == 80 || y == 81 {
				return brass
			}
			if d == 16 || d == 23 || y >= 82 {
				return seal
			}
			if x < 160 && y >= 74 && y <= 77 && d >= 18 && d <= 21 {
				return lamp
			}
			return 0x42 + shade
		case y >= 84 && d >= 16 && d <= 22 && d+y <= 111:
			if d == 16 || y == 91 {
				return seal
			}
			return 0x47 + shade
		}
		return 0
	}
	if d >= 14 {
		return 0
	}
	if y < 49 {
		return 0
	}
	if y < 82 {
		if y <= 52 && d < 8 && d+y < 56 {
			return seal
		}
		if y >= 73 {
			if d > 10 {
				return 0
			}
			if (y-73)%3 == 0 {
				return 0x46
			}
			return 0x49
		}
		if d == 13 || d >= 11 && y >= 66 {
			return seal
		}
		if d == 8 || d == 9 {
			if y == 62 || y == 63 {
				return brass
			}
			return 0x17 + shade
		}
		if y >= 56 && y <= 66 && d <= 6 {
			if d == 6 || y == 56 || y == 66 {
				return rim
			}
			if y >= 59 && y <= 62 && d <= 4 {
				if d == 3 && y == 61 {
					return 0x10
				}
				return 0x23
			}
			if y == 64 && x >= 161 && x <= 163 {
				return brass
			}
			return 0xBB
		}
		if y == 53 || y == 71 {
			return 0x41
		}
		return 0x44 + shade
	}
	if y <= 88 {
		if d <= 3 && y >= 83 && y <= 86 {
			return 0x12
		}
		if d >= 6 && y >= 83 && y <= 87 {
			return 0x34 + shade
		}
		if d > 11 {
			return 0
		}
		return seal
	}
	// Let each knee pad break the shin line, with a dark boot sole.
	if y <= 102 {
		if d > 11 || d < 2 && y >= 93 {
			return 0
		}
		if d == 11 || d == 2 || y >= 100 {
			return seal
		}
		if d >= 8 && y >= 92 && y <= 97 {
			return 0x48
		}
		return 0x44 + shade
	}
	if d < 3 || d > 12 {
		return 0
	}
	switch {
	case y <= 109:
		if y == 103 || d == 12 {
			return seal
		}
		return 0x15 + shade
	case y <= 119:
		if d == 3 || d == 12 || y == 110 {
			return seal
		}
		if y >= 117 && y <= 118 {
			return brass
		}
		return 0x43 + shade
	case y <= 124 && d == 12:
		return 0
	case y == 128 || y == 120:
		return seal
	case y >= 125:
		return 0x45 + shade
	}
	return 0x48 + shade
}
