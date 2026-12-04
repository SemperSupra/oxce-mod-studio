package main

import (
	"bytes"
	"encoding/binary"
	"math"
	"testing"
)

// A changing oscillator must integrate frequency instead of multiplying its
// current frequency by global time. Bound every adjacent PCM sample by the
// maximum derivative of both oscillators and the envelope plus rounding.
// This is signal-integrity evidence, not native playback or aesthetic approval.
func TestMusicPhaseContinuity(t *testing.T) {
	const rate = 22050
	const count = rate * 2
	for _, tc := range []struct {
		name string
		hz   float64
	}{{"geoscape", 196}, {"interception", 277}, {"tactical", 147}, {"base", 220}} {
		t.Run(tc.name, func(t *testing.T) {
			w := wave(tc.hz)
			if len(w) != 44+2*count || !bytes.Equal(w, wave(tc.hz)) {
				t.Fatal("music length or determinism")
			}
			if binary.LittleEndian.Uint32(w[24:]) != rate || binary.LittleEndian.Uint16(w[34:]) != 16 {
				t.Fatal("music PCM profile changed")
			}
			at := func(i int) int { return int(int16(binary.LittleEndian.Uint16(w[44+2*i:]))) }
			bound := int(math.Ceil(6000*(0.7*2*math.Pi*tc.hz*1.5+0.3*math.Pi*tc.hz+9)/rate)) + 2
			maxStep, peak := 0, 0
			var energy float64
			for i := 0; i < count; i++ {
				v := at(i)
				peak = max(peak, int(math.Abs(float64(v))))
				energy += float64(v) * float64(v)
				if i > 0 {
					maxStep = max(maxStep, int(math.Abs(float64(v-at(i-1)))))
				}
			}
			if at(0) != 0 || at(count-1) != 0 {
				t.Errorf("nonzero loop endpoints: %d %d", at(0), at(count-1))
			}
			if maxStep > bound {
				t.Errorf("sample discontinuity: max step %d > derivative bound %d", maxStep, bound)
			}
			rms := math.Sqrt(energy / count)
			if peak < 2000 || peak > 6000 || rms < 2000 || rms > 4000 {
				t.Errorf("silent or materially changed level: peak=%d rms=%.1f", peak, rms)
			}
			t.Logf("maxStep=%d bound=%d peak=%d rms=%.1f", maxStep, bound, peak, rms)
		})
	}
}
