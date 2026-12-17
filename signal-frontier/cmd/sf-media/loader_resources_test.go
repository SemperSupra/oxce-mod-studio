package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/png"
	"testing"
)

func TestSourceOriginalLoaderResources(t *testing.T) {
	r := loaderResources()
	if len(r) != 44 {
		t.Fatalf("resource count %d != 44", len(r))
	}
	if _, err := decodePanelSPK(r["GEOGRAPH/GRAPHS.SPK"]); err != nil {
		t.Fatalf("stock graph background: %v", err)
	}
	if !bytes.Equal(r["UFOGRAPH/TAC01.SCR"], inventoryScreen()) {
		t.Fatal("SPK skip is wrong")
	}
	if len(r["GEOGRAPH/TEXTURE.DAT"]) != 1024 {
		t.Fatal("texture")
	}
	if len(r["UFOGRAPH/MEDIBITS.DAT"]) != 52*58 {
		t.Fatal("medikit")
	}
	for n := 4; n < 20; n++ {
		if len(r[fmt.Sprintf("GEOGRAPH/BACK%02d.SCR", n)]) != 320*200 {
			t.Fatal("backdrop", n)
		}
	}
	for _, prefix := range []string{"UFOGRAPH/SMOKE", "UFOGRAPH/HIT", "UFOGRAPH/X1"} {
		tab, pck := r[prefix+".TAB"], r[prefix+".PCK"]
		if len(tab) != 512*4 || len(pck) != 512*2 {
			t.Fatal("PCK/TAB dimensions", prefix)
		}
		for n := 0; n < 512; n++ {
			offset := int(binary.LittleEndian.Uint32(tab[n*4:]))
			if offset != n*2 || pck[offset] != 0 || pck[offset+1] != 255 {
				t.Fatal("PCK/TAB offset", prefix, n)
			}
		}
	}
	for _, name := range []string{"DETBORD.PCK", "DETBORD2.PCK", "MEDIBORD.PCK", "SCANBORD.PCK", "UNIBORD.PCK"} {
		if !bytes.Equal(r["UFOGRAPH/"+name], transparentSPK()) {
			t.Fatal("SPK", name)
		}
	}
}

// Independently follow the pinned sequential PCK reader and cross-check each
// TAB entry. Unwritten trailing pixels are transparent, not missing frames.
func decodeControlSheet(pck, tab []byte, count int) ([][]byte, error) {
	if len(tab) != count*4 || count < 1 {
		return nil, fmt.Errorf("frame count")
	}
	out := make([][]byte, count)
	pos := 0
	for n := 0; n < count; n++ {
		if pos >= len(pck) || int(binary.LittleEndian.Uint32(tab[n*4:])) != pos {
			return nil, fmt.Errorf("frame %d offset", n)
		}
		frame := make([]byte, 32*40)
		pixel := int(pck[pos]) * 32
		pos++
		if pixel > len(frame) {
			return nil, fmt.Errorf("frame %d leading rows", n)
		}
		for {
			if pos >= len(pck) {
				return nil, fmt.Errorf("frame %d missing terminator", n)
			}
			v := pck[pos]
			pos++
			if v == 255 {
				break
			}
			if v == 254 {
				if pos >= len(pck) || pck[pos] == 0 {
					return nil, fmt.Errorf("frame %d invalid run", n)
				}
				pixel += int(pck[pos])
				pos++
			} else {
				if pixel >= len(frame) {
					return nil, fmt.Errorf("frame %d literal overflow", n)
				}
				frame[pixel] = v
				pixel++
			}
			if pixel > len(frame) {
				return nil, fmt.Errorf("frame %d run overflow", n)
			}
		}
		out[n] = frame
	}
	if pos != len(pck) {
		return nil, fmt.Errorf("trailing bytes")
	}
	return out, nil
}

func TestStockPresentationFrameCoverage(t *testing.T) {
	r := loaderResources()
	cases := []struct {
		prefix  string
		count   int
		visible []int
	}{
		{"TERRAIN/BLANKS", 2, []int{1}},
		{"GEOGRAPH/BASEBITS", 512, []int{0, 1, 2, 4, 5, 7, 8, 17, 18, 19, 20, 21, 33, 41, 42, 43, 44, 45, 46, 47}},
		{"GEOGRAPH/INTICON", 512, []int{0, 11}},
		{"UFOGRAPH/CURSOR", 512, []int{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16}},
	}
	for _, c := range cases {
		t.Run(c.prefix, func(t *testing.T) {
			frames, e := decodeControlSheet(r[c.prefix+".PCK"], r[c.prefix+".TAB"], c.count)
			if e != nil {
				t.Fatal(e)
			}
			visible := map[int]bool{}
			for _, n := range c.visible {
				visible[n] = true
			}
			for n, f := range frames {
				if (!bytes.Equal(f, make([]byte, 1280))) != visible[n] {
					t.Errorf("unexpected visibility frame %d", n)
				}
			}
		})
	}
}

func TestControlDecoderRejectsBrokenStreams(t *testing.T) {
	for _, c := range []struct {
		name string
		pck  []byte
		tab  []byte
	}{
		{"bad offset", []byte{0, 255}, []byte{1, 0, 0, 0}},
		{"missing end", []byte{0, 4}, []byte{0, 0, 0, 0}},
		{"run overflow", []byte{40, 254, 1, 255}, []byte{0, 0, 0, 0}},
		{"trailing bytes", []byte{0, 255, 9}, []byte{0, 0, 0, 0}},
	} {
		t.Run(c.name, func(t *testing.T) {
			if _, e := decodeControlSheet(c.pck, c.tab, 1); e == nil {
				t.Fatal("invalid stream accepted")
			}
		})
	}
}

func decodePanelSPK(b []byte) ([]byte, error) {
	out := make([]byte, 0, 64000)
	for pos := 0; pos < len(b); {
		if pos+4 > len(b) {
			return nil, fmt.Errorf("short SPK record")
		}
		flag, n := binary.LittleEndian.Uint16(b[pos:]), int(binary.LittleEndian.Uint16(b[pos+2:]))*2
		pos += 4
		if len(out)+n > 64000 {
			return nil, fmt.Errorf("SPK overflow")
		}
		switch flag {
		case 65535:
			out = append(out, make([]byte, n)...)
		case 65534:
			if pos+n > len(b) {
				return nil, fmt.Errorf("short SPK payload")
			}
			out = append(out, b[pos:pos+n]...)
			pos += n
		default:
			return nil, fmt.Errorf("unexpected SPK flag")
		}
	}
	if len(out) != 64000 {
		return nil, fmt.Errorf("SPK dimensions")
	}
	return out, nil
}

func TestStockPanelAndStance(t *testing.T) {
	p, e := decodePanelSPK(loaderResources()["UFOGRAPH/ICONS.PCK"])
	if e != nil {
		t.Fatal(e)
	}
	if !bytes.Equal(p[:144*320], make([]byte, 144*320)) {
		t.Fatal("pixels outside panel")
	}
	seen := map[string]bool{}
	for row := 0; row < 2; row++ {
		for col := 0; col < 7; col++ {
			b := []byte{}
			for y := 144 + row*16; y < 160+row*16; y++ {
				x := y*320 + 48 + col*32
				b = append(b, p[x:x+32]...)
			}
			if seen[string(b)] || bytes.Equal(b, make([]byte, 512)) {
				t.Fatal("invisible or duplicate button", row, col)
			}
			seen[string(b)] = true
		}
	}
	im, e := png.Decode(bytes.NewReader(outputs()["multiplayer/sf-kneel-button.png"]))
	if e != nil {
		t.Fatal(e)
	}
	indexed, ok := im.(*image.Paletted)
	if !ok || im.Bounds().Dx() != 64 || im.Bounds().Dy() != 16 {
		t.Fatal("stance atlas")
	}
	left, right := []byte{}, []byte{}
	for y := 0; y < 16; y++ {
		left = append(left, indexed.Pix[y*64:y*64+32]...)
		right = append(right, indexed.Pix[y*64+32:(y+1)*64]...)
	}
	if bytes.Equal(left, right) {
		t.Fatal("standing and kneeling controls identical")
	}
}

func TestNativeFallbackTerrainRecords(t *testing.T) {
	m := loaderResources()["TERRAIN/BLANKS.MCD"]
	if len(m) != 2*62 {
		t.Fatal("missing two fallback records")
	}
	if m[32] != 1 || m[39] != 255 || m[41] != 4 {
		t.Fatal("empty fallback floor flags")
	}
	f := m[62:]
	if f[32] != 0 || f[39] != 4 || f[53] != 0 || f[59] != 0 || f[8] != 3 {
		t.Fatal("scorched floor flags or bottom-layer LOFT")
	}
	for i := 0; i < 8; i++ {
		if f[i] != 1 {
			t.Fatal("scorched sprite index")
		}
	}
	for i := 9; i < 20; i++ {
		if f[i] != 0 {
			t.Fatal("scorched floor has occupied upper layer")
		}
	}
}

func TestBackPaletteDoesNotEraseAuthoredBackground(t *testing.T) {
	a := outputs()
	b, p := a["GEODATA/BACKPALS.DAT"], a["GEODATA/PALETTES.DAT"]
	if len(b) != 384 || len(p) != 3870 {
		t.Fatal("palette length")
	}
	for i := 0; i < 8; i++ {
		if !bytes.Equal(b[i*48:(i+1)*48], p[224*3:240*3]) || bytes.Equal(b[i*48:(i+1)*48], make([]byte, 48)) {
			t.Fatal("background ramp erased", i)
		}
	}
}
