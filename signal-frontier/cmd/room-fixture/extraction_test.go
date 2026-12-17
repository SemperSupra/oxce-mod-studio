package main

import "testing"

// Read the actual serialized craft, MCD and PCK. Probe both stripes halfway
// along each sloping side. A mirrored corner or an interior stripe is a false
// instruction to the player even if the numeric record and tally are correct.
func TestDeckVisualBoundary(t *testing.T) {
	deck := craftMAP()
	mcd, err := roomMCD(3)
	if err != nil {
		t.Fatal(err)
	}
	pck, tab, err := roomTerrainPCK()
	if err != nil {
		t.Fatal(err)
	}
	frames, err := reviewDecodePCK(pck, tab)
	if err != nil {
		t.Fatal(err)
	}
	field := frames[1]
	var railTiles, pads int
	for i := 0; i < 100; i++ {
		x, y := i%10, i/10
		id := int(deck[3+4*i])
		row := mcd[id*62 : (id+1)*62]
		if row[59] != 1 || row[39] != 4 {
			t.Fatalf("tile %d does not allow walk and return", i)
		}
		frame := frames[row[0]]
		for k, c := range frame {
			if (c == 0) != (field[k] == 0) {
				t.Fatalf("tile %d changed footprint at pixel %d", i, k)
			}
		}
		edge := false
		for _, s := range []struct {
			ox, oy, ix, iy int
			want           bool
		}{
			{10, 19, 11, 20, x == 0}, {22, 27, 21, 26, x == 9},
			{22, 19, 21, 20, y == 0}, {10, 27, 11, 26, y == 9},
		} {
			outer, inner := frame[32*s.oy+s.ox], frame[32*s.iy+s.ix]
			if (outer == 0x11) != s.want || (inner == 0x21) != s.want {
				t.Fatalf("tile %d side at %d,%d got %02x/%02x, rail %t", i, s.ox, s.oy, outer, inner, s.want)
			}
			edge = edge || s.want
		}
		pad := (x == 3 || x == 6) && (y == 3 || y == 6)
		if edge {
			railTiles++
		}
		if pad {
			pads++
		}
		var amber [2]int
		for k, c := range frame {
			if !edge && (c == 0x11 || c == 0x21) {
				t.Fatalf("stray rim at %d pixel %d", i, k)
			}
			if c>>4 == 3 {
				amber[(k%32)/16]++
			}
			if pad && k%32 >= 11 && k%32 <= 21 && c != frames[7][k] {
				t.Fatalf("marker intrudes into unit silhouette at %d pixel %d", i, k)
			}
		}
		want := [2]int{}
		if pad {
			want = [2]int{10, 10}
		}
		if amber != want {
			t.Fatalf("tile %d pad halves %v, want %v", i, amber, want)
		}
	}
	if railTiles != 36 || pads != 4 {
		t.Fatalf("got %d rim tiles, %d pads", railTiles, pads)
	}
}

func TestUprightsKeepFloorClear(t *testing.T) {
	floor := roomArtFrame(1)
	for id := 16; id <= 18; id++ {
		art := roomArtFrame(id)
		amber := 0
		for pos, c := range art {
			if c == 0 {
				continue
			}
			if floor[pos] != 0 || c>>4 == 8 || (pos%32 < 16) != (id == 17) {
				t.Fatalf("frame %d paints the wrong layer or side at %d", id, pos)
			}
			if c>>4 == 3 {
				amber++
			}
		}
		if (id == 18) != (amber > 0) {
			t.Fatalf("frame %d has %d door control pixels", id, amber)
		}
	}
}
