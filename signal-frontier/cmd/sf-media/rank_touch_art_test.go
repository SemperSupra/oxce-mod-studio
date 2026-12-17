package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/png"
	"testing"
)

// Decode the actual emitted compact BASEBITS frames using their TAB bounds.
func TestOriginalRankBadgesAndTinyRanks(t *testing.T) {
	assets := outputs()
	pck, tab := assets["GEOGRAPH/BASEBITS.PCK"], assets["GEOGRAPH/BASEBITS.TAB"]
	if len(tab) != 512*4 {
		t.Fatal("BASEBITS TAB frame count")
	}
	ranks := map[string]bool{}
	for rank := 0; rank < 6; rank++ {
		n := 42+rank
		start := int(binary.LittleEndian.Uint32(tab[4*n:]))
		end := int(binary.LittleEndian.Uint32(tab[4*(n+1):]))
		if start < 0 || start+2 > end || end > len(pck) || pck[start] != 0 || pck[end-1] != 255 {
			t.Fatalf("invalid rank frame %d", n)
		}
		pixels := make([]byte, 32*40)
		at := 0
		for i := start+1; i < end-1; i++ {
			v := pck[i]
			if v == 254 {
				i++
				if i >= end-1 {
					t.Fatal("truncated rank skip")
				}
				at += int(pck[i])
				if at > len(pixels) {
					t.Fatal("rank skip outside surface")
				}
			} else {
				if v == 255 || at >= len(pixels) {
					t.Fatal("invalid rank pixel")
				}
				pixels[at] = v
				at++
			}
		}
		want := baseFrame(n)
		if !bytes.Equal(pixels, want[:]) {
			t.Fatal("encoded rank differs from source", n)
		}
		pips := 0
		for y := 0; y < 40; y++ {
			for x := 0; x < 32; x++ {
				v := pixels[y*32+x]
				if (x >= 26 || y >= 23) && v != 0 {
					t.Fatal("rank art outside actual personnel viewport", n, x, y)
				}
				if v == 0x12 {
					pips++
				}
			}
		}
		if pips != 12*(rank+1) {
			t.Fatal("rank pips incorrect or blank", rank, pips)
		}
		ranks[string(pixels)] = true
	}
	if len(ranks) != 6 {
		t.Fatal("duplicate rank artwork")
	}
	im := decodeUIArt(t, assets["multiplayer/sf-tiny-ranks.png"], 42, 7)
	masks := map[string]bool{}
	for rank := 0; rank < 6; rank++ {
		mask := make([]byte, 0, 49)
		count := 0
		for y := 0; y < 7; y++ {
			for x := 0; x < 7; x++ {
				if im.ColorIndexAt(rank*7+x,y) != 0 {
					count++
					mask = append(mask, 1)
				} else {
					mask = append(mask, 0)
				}
			}
		}
		if count != 2*(rank+1) {
			t.Fatal("wrong tiny rank pip count", rank, count)
		}
		masks[string(mask)] = true
	}
	if len(masks) != 6 {
		t.Fatal("tiny ranks differ only in color or are identical")
	}
}

func decodeUIArt(t *testing.T, data []byte, w,h int) *image.Paletted {
	t.Helper()
	decoded, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	im, ok := decoded.(*image.Paletted)
	if !ok || im.Bounds() != image.Rect(0,0,w,h) {
		t.Fatal("wrong UI indexed sheet geometry")
	}
	return im
}

func TestTouchControlRoleAndPressedState(t *testing.T) {
	im := decodeUIArt(t, outputs()["multiplayer/sf-touch-controls.png"], 320,24)
	labels := map[string]bool{}
	for role := 0; role < 5; role++ {
		mask := make([]byte, 0, 32*5)
		for y := 0; y < 5; y++ {
			for x := 0; x < 32; x++ {
				idle := im.ColorIndexAt(role*64+x, 8+y)
				active := im.ColorIndexAt(role*64+32+x, 9+y)
				if idle != active {
					t.Fatal("control role changed between states", role)
				}
				if idle == 0x12 {
					mask = append(mask, 1)
				} else {
					mask = append(mask, 0)
				}
			}
		}
		labels[string(mask)] = true
		if im.ColorIndexAt(role*64+16,19) == 0x32 ||
			im.ColorIndexAt(role*64+32+16,19) != 0x32 ||
			im.ColorIndexAt(role*64+32+16,18) != 0x12 {
			t.Fatal("active state not indicated by geometry", role)
		}
	}
	if len(labels) != 5 {
		t.Fatal("different stock controls use duplicate labels")
	}
}
