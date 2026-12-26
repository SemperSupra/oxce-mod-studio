package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
)

// Stock reads START_POINT from each tile's floor record. Test the packaged
// resources independently of the generator, including the craft overlay.
func auditExtraction(items map[string][]byte) error {
	mcd := items[data+"TERRAIN/SFROOM.MCD"]
	const record = 62
	if len(mcd) != 21*record {
		return fmt.Errorf("SFROOM_record_count: got %d bytes", len(mcd))
	}
	legacy := mcd[record : 2*record]
	if legacy[53] != 0 || legacy[59] != 1 || legacy[39] != 4 {
		return fmt.Errorf("original_SFROOM_floor_not_walkable_start")
	}
	for _, id := range []int{7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20} {
		row := mcd[id*record : (id+1)*record]
		frame, target := byte(id-1), byte(1)
		if id == 7 {
			frame, target = 1, 0
		}
		if row[59] != target {
			return fmt.Errorf("SFROOM_wrong_return_type: record %d", id)
		}
		if !bytes.Equal(row[8:59], legacy[8:59]) || !bytes.Equal(row[60:], legacy[60:]) {
			return fmt.Errorf("SFROOM_floor_physics_changed: record %d", id)
		}
		for _, ref := range row[:8] {
			if ref != frame {
				return fmt.Errorf("SFROOM_wrong_floor_frame: record %d", id)
			}
		}
	}

	// Fresh walls and doors must keep the original gameplay bytes. Only
	// the eight sprite references may change to omit the baked-in floor.
	// The access panel (record 19) is the one animated record: its phase
	// slots must be exactly the authored brightness ping-pong below —
	// the panel's original frame at the two middle-dwell steps, the
	// appended dim/bright frames around it. Anything else is corruption.
	for i, part := range []byte{2, 1, 2} {
		oldID, id := 2+i, 17+i
		old := mcd[oldID*record : (oldID+1)*record]
		row := mcd[id*record : (id+1)*record]
		if row[53] != part || !bytes.Equal(row[8:], old[8:]) {
			return fmt.Errorf("SFROOM_structure_changed: record %d", id)
		}
		want := [8]byte{byte(id - 1), byte(id - 1), byte(id - 1), byte(id - 1),
			byte(id - 1), byte(id - 1), byte(id - 1), byte(id - 1)}
		if id == 19 {
			want = [8]byte{20, 21, 18, 22, 22, 18, 21, 20}
		}
		for phase, ref := range row[:8] {
			if ref != want[phase] {
				return fmt.Errorf("SFROOM_wrong_structure_frame: record %d", id)
			}
		}
	}

	field := items[data+"MAPS/SF_ROOM10.MAP"]
	deck := items[data+"MAPS/SFREL00.MAP"]
	for _, mp := range [][]byte{field, deck} {
		if len(mp) != 403 || !bytes.Equal(mp[:3], []byte{10, 10, 1}) {
			return fmt.Errorf("relay_map_shape")
		}
	}
	// The perimeter has four distinct edges and four corner combinations.
	offset := [10]byte{0: 1, 9: 2}
	for i := 0; i < 100; i++ {
		at := 3 + 4*i
		if field[at] != 7 {
			return fmt.Errorf("SF_ROOM10_wrong_field_floor: tile %d", i)
		}
		// Native MAP order is floor, west wall, north wall, object.
		x, y := i%10, i/10
		var west, north, object byte
		if y >= 1 && (x == 1 || x == 9) {
			west = 18
		}
		if x >= 1 && (y == 1 || y == 9) {
			north = 17
		}
		switch i {
		case 15:
			north = 19
		case 33:
			object = 5
		case 66:
			object = 6
		}
		if field[at+1] != west || field[at+2] != north || field[at+3] != object {
			return fmt.Errorf("SF_ROOM10_structure_mismatch: tile %d", i)
		}
		want := 8 + offset[x] + 3*offset[y]
		if (x == 3 || x == 6) && (y == 3 || y == 6) {
			want = 20
		}
		if deck[at] != want {
			return fmt.Errorf("SFREL00_wrong_deck_marker: tile %d", i)
		}
		if deck[at+1]|deck[at+2]|deck[at+3] != 0 {
			return fmt.Errorf("SFREL00_obstructed_deck: tile %d", i)
		}
	}
	route := items[data+"ROUTES/SFREL00.RMP"]
	if len(route) != 6*24 {
		return fmt.Errorf("SFREL00_route_count")
	}
	var occupied [10][10]bool
	for i := 0; i < 6; i++ {
		r := route[i*24 : (i+1)*24]
		y, x := r[0], r[1]
		if x >= 10 || y >= 10 || r[2] != 0 || occupied[y][x] {
			return fmt.Errorf("SFREL00_bad_route_position: node %d", i)
		}
		occupied[y][x] = true
		if i < 4 && (r[20] != 1 || r[23] == 0) || i >= 4 && (r[20] != 0 || r[23] != 0) {
			return fmt.Errorf("SFREL00_invalid_spawn: node %d", i)
		}
		// Four distinct player nodes must fall on the four marked pads.
		if (deck[3+4*(int(y)*10+int(x))] == 20) != (i < 4) {
			return fmt.Errorf("SFREL00_pad_spawn_mismatch: node %d", i)
		}
	}
	return auditTerrainFrames(items[data+"TERRAIN/SFROOM.TAB"], items[data+"TERRAIN/SFROOM.PCK"])
}

// The current generator writes dense 32x40 frames with zero skipped rows.
// 23 frames: the original 20 plus the access panel's three appended
// brightness steps (its fourth step is the original panel frame).
func auditTerrainFrames(tab, pck []byte) error {
	const size = 1 + 32*40 + 1
	if len(tab) != 23*4 || len(pck) != 23*size {
		return fmt.Errorf("SFROOM_frame_count")
	}
	seen := map[string]bool{}
	for i := 0; i < 23; i++ {
		at := i * size
		if binary.LittleEndian.Uint32(tab[4*i:]) != uint32(at) {
			return fmt.Errorf("terrain_tab_offsets_invalid: frame %d", i)
		}
		pixels := pck[at+1 : at+size-1]
		if pck[at] != 0 || pck[at+size-1] != 255 || bytes.IndexByte(pixels, 254) >= 0 || bytes.IndexByte(pixels, 255) >= 0 {
			return fmt.Errorf("SFROOM_bad_dense_frame: frame %d", i)
		}
		if i >= 7 && (seen[string(pixels)] || len(bytes.Trim(pixels, "\x00")) == 0) {
			if i >= 16 && i <= 18 {
				return fmt.Errorf("SFROOM_missing_or_repeated_structure_art: frame %d", i)
			}
			return fmt.Errorf("SFROOM_missing_or_repeated_deck_art: frame %d", i)
		}
		// Walls may be drawn above the craft overlay. A west wall belongs
		// to the left half, north to the right. Neither can repaint the floor.
		if i >= 16 && i <= 18 {
			floor := pck[size+1 : 2*size-1]
			for pos, ink := range pixels {
				if ink == 0 {
					continue
				}
				if floor[pos] != 0 {
					return fmt.Errorf("SFROOM_panel_overdraw: frame %d pixel %d", i, pos)
				}
				if (pos%32 < 16) != (i == 17) {
					return fmt.Errorf("SFROOM_panel_orientation: frame %d pixel %d", i, pos)
				}
			}
		}
		seen[string(pixels)] = true
	}
	return nil
}
