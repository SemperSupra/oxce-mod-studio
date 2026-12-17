package main

import "testing"

// Q2 source-only acceptance, not a native renderer or a qualitative Q3 pass.
// Compare all eight directions against the expedition material bible: the
// armor must not remain the prior all-steel torso with only a bronze plate.
func TestSurveyorExpeditionIvoryAndOchreMaterialEveryFacing(t *testing.T) {
	for d := 0; d < 8; d++ {
		im := artFrame("surveyor", 32+d)
		ivory, amber, bronze, steel := 0, 0, 0, 0
		for y := 14; y <= 24; y++ {
			for x := 8; x <= 24; x++ {
				switch im[y*32+x] {
				case spriteIvory:
					ivory++
				case spriteAmber:
					amber++
				case spriteBronze:
					bronze++
				case spriteSteel:
					steel++
				}
			}
		}
		if ivory < 15 || amber < 4 || bronze < 12 {
			t.Errorf("direction %d torso material semantic fail: ivory=%d amber=%d bronze=%d steel=%d", d, ivory, amber, bronze, steel)
		}
		// Legs and torso should never be accepted on palette novelty alone.
		// Visual Q3 review of full motion and stock draw routine is separately held.
	}
}
