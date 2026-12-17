package oxceasset

import (
	"bytes"
	"encoding/binary"
	"math/rand"
	"testing"
)

// Independent stock-shaped stream decoder. TAB is checked as an additional
// integrity condition; like stock, the decoder consumes PCK sequentially.
func checkRoundtrip(t *testing.T, w, h int, frames [][]byte, mode PCKMode) int {
	t.Helper()
	pck, tab, err := EncodePCK(w, h, len(frames), mode, func(n int) []byte { return frames[n] })
	if err != nil {
		t.Fatal(err)
	}
	if len(tab) != 4*len(frames) {
		t.Fatal("TAB count")
	}
	pos := 0
	for n, want := range frames {
		if pos >= len(pck) || int(binary.LittleEndian.Uint32(tab[4*n:])) != pos {
			t.Fatal("TAB offset", n)
		}
		got := make([]byte, w*h)
		at := int(pck[pos]) * w
		pos++
		for {
			if pos >= len(pck) {
				t.Fatal("missing terminator")
			}
			v := pck[pos]
			pos++
			if v == 255 {
				break
			}
			if v == 254 {
				if pos >= len(pck) || pck[pos] == 0 {
					t.Fatal("invalid run")
				}
				at += int(pck[pos])
				pos++
			} else {
				if at >= len(got) {
					t.Fatal("literal overflow")
				}
				got[at] = v
				at++
			}
			if at > len(got) {
				t.Fatal("run overflow")
			}
		}
		if !bytes.Equal(got, want) {
			t.Fatalf("frame %d decoded pixels differ", n)
		}
	}
	if pos != len(pck) {
		t.Fatal("extra bytes")
	}
	return len(pck)
}
func TestDenseCompatibility(t *testing.T) {
	f := []byte{0, 3, 0, 9}
	pck, tab, e := EncodePCK(2, 2, 2, Dense, func(int) []byte { return f })
	if e != nil || !bytes.Equal(pck, []byte{0, 0, 3, 0, 9, 255, 0, 0, 3, 0, 9, 255}) || !bytes.Equal(tab, []byte{0, 0, 0, 0, 6, 0, 0, 0}) {
		t.Fatal(pck, tab, e)
	}
}
func TestCompactBlankAndLongRuns(t *testing.T) {
	blank := make([]byte, 1280)
	f := make([]byte, 1280)
	f[0] = 253
	f[256] = 7
	f[512] = 8
	f[1279] = 9
	frames := [][]byte{blank, f, blank}
	if got, want := checkRoundtrip(t, 32, 40, frames, Compact), checkRoundtrip(t, 32, 40, frames, Dense); got >= want {
		t.Fatal(got, want)
	}
}
func TestRandomizedPixelPreservation(t *testing.T) {
	rng := rand.New(rand.NewSource(31001))
	frames := make([][]byte, 100)
	for i := range frames {
		frames[i] = make([]byte, 32*48)
		for j := range frames[i] {
			if rng.Intn(5) == 0 {
				frames[i][j] = byte(rng.Intn(254))
			}
		}
	}
	checkRoundtrip(t, 32, 48, frames, Compact)
	checkRoundtrip(t, 32, 48, frames, Dense)
}
func TestRejectInvalidInputs(t *testing.T) {
	cases := []struct {
		name    string
		w, h, n int
		mode    PCKMode
		render  func(int) []byte
	}{
		{"zero dimension", 0, 1, 1, Compact, func(int) []byte { return nil }},
		{"too many pixels", 4096, 4096, 9, Compact, func(int) []byte { return nil }},
		{"empty", 1, 1, 0, Compact, func(int) []byte { return nil }},
		{"bad mode", 1, 1, 1, "unknown", func(int) []byte { return []byte{1} }},
		{"wrong frame size", 2, 2, 1, Compact, func(int) []byte { return []byte{1} }},
		{"reserved skip", 1, 1, 1, Dense, func(int) []byte { return []byte{254} }},
		{"reserved terminator", 1, 1, 1, Compact, func(int) []byte { return []byte{255} }},
		{"nil renderer", 1, 1, 1, Compact, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			a, b, e := EncodePCK(c.w, c.h, c.n, c.mode, c.render)
			if e == nil || a != nil || b != nil {
				t.Fatal("invalid input accepted")
			}
		})
	}
}
