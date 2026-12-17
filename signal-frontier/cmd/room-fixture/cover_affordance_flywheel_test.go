package main

import "testing"

// Source-level legibility guard: at the actual 1x 32x40 tile, low (half)
// cover must retain a conspicuous, shape-coded warm safety band, unlike
// full-height solid cover's cold vent. This is NOT stock-engine collision,
// LOS or human Q3/Q4 proof.
func TestHalfCoverHasReadableMultiStripeHazardAffordance(t *testing.T) {
    half, full := roomArtFrame(5), roomArtFrame(6)
    warm := 0
    for y := 19; y <= 24; y++ {
        for x := 12; x <= 21; x++ {
            if half[y*roomW+x] >> 4 == 3 { warm++ }
        }
    }
    if warm < 22 {
        t.Fatalf("1x half-cover warning band only %d warm pixels; need >=22", warm)
    }
    if half == full { t.Fatal("full and half cover must remain different silhouettes") }
    for y := 1; y < roomH-1; y++ {
        if half[y*roomW]==0 && full[y*roomW]==0 { continue }
        t.Fatal("cover art must not touch native viewport border")
    }
}
