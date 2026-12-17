package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"image"
	"image/png"
	"strings"
	"testing"
)

// These are original-source format diagnostics, not proof that OXCE renders
// the same RGBs after assigning a state-specific 8-bit screen palette.
func TestIndexedSourcePixelsAndAlphaContract(t *testing.T) {
	assets := outputs()
	pngCount := 0
	conflicting := 0
	pal := assets["GEODATA/PALETTES.DAT"]
	if len(pal) != 5*(256*3+6) {
		t.Fatalf("unexpected authored palette length %d", len(pal))
	}
	for name, data := range assets {
		if !strings.HasSuffix(strings.ToLower(name), ".png") {
			continue
		}
		im, e := png.Decode(bytes.NewReader(data))
		if e != nil {
			t.Fatalf("%s invalid PNG: %v", name, e)
		}
		indexed, ok := im.(*image.Paletted)
		if !ok {
			t.Fatalf("%s not indexed", name)
		}
		if len(indexed.Palette) > 256 {
			t.Fatalf("%s >256 entries", name)
		}
		if len(indexed.Palette) == 0 {
			t.Fatalf("%s missing palette", name)
		}
		_, _, _, a := indexed.Palette[0].RGBA()
		if a != 0 {
			t.Fatalf("%s transparency index zero is opaque", name)
		}
		if indexed.Bounds().Dx() > 320 || indexed.Bounds().Dy() > 200 {
			t.Fatalf("%s exceeds logical screen dimensions", name)
		}
		seen := map[uint8]bool{}
		for _, idx := range indexed.Pix {
			seen[idx] = true
			if int(idx) >= len(indexed.Palette) {
				t.Fatalf("%s undefined index %d", name, idx)
			}
		}
		for idx := range seen {
			if idx == 0 {
				continue
			}
			r, g, b, _ := indexed.Palette[idx].RGBA()
			// Palette .DAT stores 0..63 six-bit RGB, OXCE multiplies by 4.
			off := int(idx) * 3
			if off+2 >= len(pal) {
				t.Fatalf("%s bad bank0 palette index %d", name, idx)
			}
			if byte(r/257) != pal[off]*4 || byte(g/257) != pal[off+1]*4 || byte(b/257) != pal[off+2]*4 {
				conflicting++
			}
		}
		pngCount++
	}
	if pngCount < 6 {
		t.Fatalf("expected the six owner-original UI indexed PNGs, got %d", pngCount)
	}
	t.Logf("SOURCE_VISUAL_REVIEW_REQUIRED: %d PNGs checked, %d source PNG index/bank0 color disagreements; native OXCE palette mapping NOT_RUN", pngCount, conflicting)
}

func TestSourceBackdropColorEntropyDebt(t *testing.T) {
	assets := outputs()
	total, lowDiversity := 0, 0
	for name, b := range assets {
		if !strings.HasSuffix(name, ".SCR") || len(b) != 320*200 {
			continue
		}
		used := map[byte]bool{}
		for _, v := range b {
			used[v] = true
		}
		if len(used) == 0 {
			t.Fatalf("blank raw index buffer %s", name)
		}
		if len(used) <= 3 {
			lowDiversity++
		}
		total++
	}
	if total < 5 {
		t.Fatalf("expected full-screen source backgrounds, got %d", total)
	}
	t.Logf("DESIGN_DEBT: %d/%d full 320x200 source screens use <=3 indices", lowDiversity, total)
}

func TestSourceUnitFrameDiversityReceipt(t *testing.T) {
	assets := outputs()
	diversity := []string{}
	for _, name := range []string{"SFSURVEY", "SFPROBE", "BIGOBS", "FLOOROB", "HANDOB"} {
		pck := assets["UNITS/"+name+".PCK"]
		tab := assets["UNITS/"+name+".TAB"]
		if len(tab) != 512*4 {
			t.Fatalf("%s TAB frame count invalid", name)
		}
		uniq := map[[32]byte]bool{}
		for i := 0; i < 512; i++ {
			off := int(binary.LittleEndian.Uint32(tab[i*4:]))
			next := len(pck)
			if i+1 < 512 {
				next = int(binary.LittleEndian.Uint32(tab[(i+1)*4:]))
			}
			if off < 0 || next > len(pck) || next <= off || next-off < 2 || pck[next-1] != 255 {
				t.Fatalf("%s invalid PCK frame %d", name, i)
			}
			hash := sha256.Sum256(pck[off:next])
			uniq[hash] = true
		}
		if len(uniq) <= 52 {
			diversity = append(diversity, fmt.Sprintf("%s=%d/512", name, len(uniq)))
		}
		if len(uniq) < 1 {
			t.Fatalf("missing frame payloads for %s", name)
		}
	}
	t.Logf("DESIGN_DEBT unit frame diversity: %s", strings.Join(diversity, ", "))
}
