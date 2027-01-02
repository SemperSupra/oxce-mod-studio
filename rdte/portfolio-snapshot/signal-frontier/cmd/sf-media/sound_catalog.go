package main

import (
	"encoding/binary"
	"math"
)

// Original short PCM cues, not retail audio. The stock loader skips a one-byte
// name length before each RIFF payload. Use 22050 Hz to avoid its legacy
// sub-11025 Hz 8-bit resampling path. No music tracks or sound IDs are changed.
func cueWAV(hz, glide float64, ms int) []byte {
	const rate = 22050
	n := rate * ms / 1000
	b := make([]byte, 44+2*n)
	copy(b, "RIFF")
	binary.LittleEndian.PutUint32(b[4:], uint32(len(b)-8))
	copy(b[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(b[16:], 16)
	binary.LittleEndian.PutUint16(b[20:], 1)
	binary.LittleEndian.PutUint16(b[22:], 1)
	binary.LittleEndian.PutUint32(b[24:], rate)
	binary.LittleEndian.PutUint32(b[28:], rate*2)
	binary.LittleEndian.PutUint16(b[32:], 2)
	binary.LittleEndian.PutUint16(b[34:], 16)
	copy(b[36:], "data")
	binary.LittleEndian.PutUint32(b[40:], uint32(2*n))
	for i := 0; i < n; i++ {
		t := float64(i) / rate
		u := float64(i) / float64(n-1)
		env := math.Min(1, t*250) * math.Pow(1-u, 2)
		phase := 2 * math.Pi * t * (hz + glide*u/2)
		v := int16(math.Round(4600 * env * (0.78*math.Sin(phase) + 0.22*math.Sin(phase*2))))
		binary.LittleEndian.PutUint16(b[44+2*i:], uint16(v))
	}
	return b
}

// Offset/size index followed by zero-length names and canonical WAV payloads.
func encodeSoundCAT(cues [][]byte) []byte {
	b := make([]byte, len(cues)*8)
	for i, wav := range cues {
		binary.LittleEndian.PutUint32(b[i*8:], uint32(len(b)))
		binary.LittleEndian.PutUint32(b[i*8+4:], uint32(len(wav)))
		b = append(b, 0)
		b = append(b, wav...)
	}
	return b
}

// Keep the stock default ID ranges addressable. GEO 0 is the button press;
// 1..3 are window popups. Remaining cues are first-pass synthetic game audio,
// not evidence of full event mapping, native playback or final art quality.
func soundCatalogs() map[string][]byte {
	geo := make([][]byte, 14)
	for i := range geo {
		geo[i] = cueWAV(float64(420+23*i), float64(90-11*i), 90+i*7)
	}
	geo[0] = cueWAV(880, -240, 42)
	geo[1] = cueWAV(440, 220, 110)
	geo[2] = cueWAV(550, 250, 130)
	geo[3] = cueWAV(660, -180, 150)
	battle := make([][]byte, 40)
	for i := range battle {
		battle[i] = cueWAV(float64(170+17*i), float64(-30-i), 80+i*3)
	}
	// Stock door, mechanical and inventory cue IDs; footsteps are short paired
	// variations. No claim that these are the final material-specific sounds.
	battle[2] = cueWAV(130, -90, 190)
	battle[3] = cueWAV(280, -120, 160)
	battle[5] = cueWAV(95, -45, 280)
	battle[15] = cueWAV(180, 35, 230)
	battle[17] = cueWAV(410, -150, 90)
	battle[20] = cueWAV(240, 150, 180)
	battle[21] = cueWAV(390, -160, 180)
	for i := 22; i < 38; i++ {
		battle[i] = cueWAV(float64(95+7*(i-22)), float64(-45+(i%2)*18), 55+(i-22)*3)
	}
	battle[38] = cueWAV(170, -80, 80)
	battle[39] = cueWAV(310, -120, 105)
	return map[string][]byte{"SOUND/SAMPLE.CAT": encodeSoundCAT(geo), "SOUND/SAMPLE2.CAT": encodeSoundCAT(battle)}
}
