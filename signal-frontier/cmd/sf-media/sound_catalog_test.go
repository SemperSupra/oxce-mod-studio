package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"testing"
)

func TestOriginalSoundCatalogs(t *testing.T) {
	a, b := soundCatalogs(), soundCatalogs()
	for name, count := range map[string]int{"SOUND/SAMPLE.CAT": 14, "SOUND/SAMPLE2.CAT": 40} {
		t.Run(name, func(t *testing.T) {
			cat := a[name]
			if !bytes.Equal(cat, b[name]) {
				t.Fatal("nondeterministic CAT")
			}
			if len(cat) < count*8 || int(binary.LittleEndian.Uint32(cat)) != count*8 {
				t.Fatal("wrong index size")
			}
			seen := map[[32]byte]bool{}
			end := count * 8
			for i := 0; i < count; i++ {
				start := int(binary.LittleEndian.Uint32(cat[i*8:]))
				size := int(binary.LittleEndian.Uint32(cat[i*8+4:]))
				if start != end || size < 46 || start+1+size > len(cat) || cat[start] != 0 {
					t.Fatalf("invalid entry %d", i)
				}
				w := cat[start+1 : start+1+size]
				end = start + 1 + size
				if string(w[:4]) != "RIFF" || string(w[8:16]) != "WAVEfmt " || string(w[36:40]) != "data" || int(binary.LittleEndian.Uint32(w[4:]))+8 != len(w) || int(binary.LittleEndian.Uint32(w[40:])) != len(w)-44 {
					t.Fatalf("invalid RIFF %d", i)
				}
				if binary.LittleEndian.Uint16(w[20:]) != 1 || binary.LittleEndian.Uint16(w[22:]) != 1 || binary.LittleEndian.Uint32(w[24:]) != 22050 || binary.LittleEndian.Uint16(w[34:]) != 16 {
					t.Fatalf("wrong PCM format %d", i)
				}
				var peak int
				for j := 44; j < len(w); j += 2 {
					v := int(int16(binary.LittleEndian.Uint16(w[j:])))
					if v < 0 {
						v = -v
					}
					if v > peak {
						peak = v
					}
				}
				h := sha256.Sum256(w)
				if peak < 100 || peak > 6000 || seen[h] {
					t.Fatalf("silent/clipped/duplicate cue %d", i)
				}
				seen[h] = true
			}
			if end != len(cat) {
				t.Fatal("trailing bytes")
			}
		})
	}
}
