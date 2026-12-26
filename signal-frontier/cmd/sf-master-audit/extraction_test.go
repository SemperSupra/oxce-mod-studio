package main

import (
	"encoding/binary"
	"strings"
	"testing"
)

// A small independent resource fixture for the audit. The integration suite
// checks the original content hashes against actual generator output.
func extractionFixture() map[string][]byte {
	field, deck := make([]byte, 403), make([]byte, 403)
	layout := [3][3]byte{{12, 11, 13}, {9, 8, 10}, {15, 14, 16}}
	region := [10]int{0, 1, 1, 1, 1, 1, 1, 1, 1, 2}
	for _, mp := range [][]byte{deck, field} {
		copy(mp, []byte{10, 10, 1})
	}
	for i := 0; i < 100; i++ {
		field[3+i*4] = 7
		deck[3+i*4] = layout[region[i/10]][region[i%10]]
	}
	// Flat offsets for the west and north wall slots in the original MAP.
	for i := 1; i <= 9; i++ {
		field[3+4*(10*i+1)+1], field[3+4*(10*i+9)+1] = 18, 18
		field[3+4*(10+i)+2], field[3+4*(90+i)+2] = 17, 17
	}
	field[3+4*15+2] = 19
	field[3+4*33+3], field[3+4*66+3] = 5, 6
	route := make([]byte, 6*24)
	for i, tile := range []int{33, 36, 66, 63, 84, 85} {
		route[i*24], route[i*24+1] = byte(tile/10), byte(tile%10)
		if i < 4 {
			deck[3+4*tile] = 20
			route[i*24+20], route[i*24+23] = 1, 1
		}
	}
	mcd := make([]byte, 21*62)
	for id := 1; id < 17; id++ {
		row := mcd[id*62 : (id+1)*62]
		row[39], row[59] = 4, 1
		if id == 7 {
			row[59] = 0
		}
		for phase := 0; phase < 8; phase++ {
			if id < 8 {
				row[phase] = 1
			} else {
				row[phase] = byte(id - 1)
			}
		}
	}
	for i, part := range []byte{2, 1, 2} {
		src, dst := (2+i)*62, (17+i)*62
		mcd[src+53], mcd[src+59] = part, 0
		if i == 2 {
			mcd[src+35] = 1
		}
		copy(mcd[dst:dst+62], mcd[src:src+62])
		for phase := 0; phase < 8; phase++ {
			mcd[src+phase], mcd[dst+phase] = byte(i+2), byte(i+16)
		}
	}
	for phase, frame := range [8]byte{20, 21, 18, 22, 22, 18, 21, 20} {
		mcd[19*62+phase] = frame
	}
	copy(mcd[20*62:], mcd[62:2*62])
	for phase := 0; phase < 8; phase++ {
		mcd[20*62+phase] = 19
	}
	pck, tab := make([]byte, 23*1282), make([]byte, 23*4)
	for i := 0; i < 23; i++ {
		binary.LittleEndian.PutUint32(tab[i*4:], uint32(i*1282))
		pixel := 16
		if i == 1 {
			pixel = 23*32 + 16
		} else if i == 17 {
			pixel = 15
		}
		pck[i*1282+1+pixel], pck[i*1282+1281] = byte(i), 255
	}
	return map[string][]byte{
		data + "MAPS/SF_ROOM10.MAP": field, data + "MAPS/SFREL00.MAP": deck,
		data + "ROUTES/SFREL00.RMP": route, data + "TERRAIN/SFROOM.MCD": mcd,
		data + "TERRAIN/SFROOM.PCK": pck, data + "TERRAIN/SFROOM.TAB": tab,
	}
}

func TestExtractionAudit(t *testing.T) {
	if err := auditExtraction(extractionFixture()); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, file string
		offset     int
		value      byte
		want       string
	}{
		{"old save retagged", "TERRAIN/SFROOM.MCD", 62 + 59, 0, "original_SFROOM_floor_not_walkable_start"},
		{"field returns", "TERRAIN/SFROOM.MCD", 7*62 + 59, 1, "SFROOM_wrong_return_type"},
		{"corner stranded", "TERRAIN/SFROOM.MCD", 16*62 + 59, 0, "SFROOM_wrong_return_type"},
		{"cost drift", "TERRAIN/SFROOM.MCD", 8*62 + 39, 255, "SFROOM_floor_physics_changed"},
		{"wrong final phase", "TERRAIN/SFROOM.MCD", 10*62 + 7, 1, "SFROOM_wrong_floor_frame"},
		{"old room", "MAPS/SF_ROOM10.MAP", 3 + 4*99, 1, "SF_ROOM10_wrong_field_floor"},
		{"legacy wall", "MAPS/SF_ROOM10.MAP", 3 + 4*12 + 2, 2, "SF_ROOM10_structure_mismatch"},
		{"legacy door", "MAPS/SF_ROOM10.MAP", 3 + 4*15 + 2, 4, "SF_ROOM10_structure_mismatch"},
		{"wall reversed", "MAPS/SF_ROOM10.MAP", 3 + 4*21 + 1, 17, "SF_ROOM10_structure_mismatch"},
		{"unexpected wall", "MAPS/SF_ROOM10.MAP", 3 + 4*22 + 1, 18, "SF_ROOM10_structure_mismatch"},
		{"moved cover", "MAPS/SF_ROOM10.MAP", 3 + 4*33 + 3, 0, "SF_ROOM10_structure_mismatch"},
		{"door flag", "TERRAIN/SFROOM.MCD", 19*62 + 35, 0, "SFROOM_structure_changed"},
		{"wall layer", "TERRAIN/SFROOM.MCD", 17*62 + 53, 1, "SFROOM_structure_changed"},
		{"wall collision", "TERRAIN/SFROOM.MCD", 18*62 + 8, 1, "SFROOM_structure_changed"},
		{"legacy phase", "TERRAIN/SFROOM.MCD", 17*62 + 7, 2, "SFROOM_wrong_structure_frame"},
		{"panel phase drift", "TERRAIN/SFROOM.MCD", 19*62 + 0, 18, "SFROOM_wrong_structure_frame"},
		{"legacy art", "TERRAIN/SFROOM.PCK", 18*1282 + 1 + 16, 4, "SFROOM_missing_or_repeated_structure_art"},
		{"baked soil", "TERRAIN/SFROOM.PCK", 16*1282 + 1 + 23*32 + 16, 0x86, "SFROOM_panel_overdraw"},
		{"mirrored west", "TERRAIN/SFROOM.PCK", 17*1282 + 1 + 21, 0x45, "SFROOM_panel_orientation"},
		{"wrong edge", "MAPS/SFREL00.MAP", 3 + 4*20, 10, "SFREL00_wrong_deck_marker"},
		{"missing corner", "MAPS/SFREL00.MAP", 3, 8, "SFREL00_wrong_deck_marker"},
		{"blocked deck", "MAPS/SFREL00.MAP", 3 + 4*44 + 3, 5, "SFREL00_obstructed_deck"},
		{"missing pad", "MAPS/SFREL00.MAP", 3 + 4*36, 8, "SFREL00_wrong_deck_marker"},
		{"extra pad", "MAPS/SFREL00.MAP", 3 + 4*47, 20, "SFREL00_wrong_deck_marker"},
		{"pad return lost", "TERRAIN/SFROOM.MCD", 20*62 + 59, 0, "SFROOM_wrong_return_type"},
		{"pad phase lost", "TERRAIN/SFROOM.MCD", 20*62 + 3, 7, "SFROOM_wrong_floor_frame"},
		{"pad art duplicated", "TERRAIN/SFROOM.PCK", 19*1282 + 1 + 16, 7, "SFROOM_missing_or_repeated_deck_art"},
		{"misplaced spawn", "ROUTES/SFREL00.RMP", 24 + 1, 4, "SFREL00_pad_spawn_mismatch"},
		{"overlap", "ROUTES/SFREL00.RMP", 24 + 1, 3, "SFREL00_bad_route_position"},
		{"spawn disabled", "ROUTES/SFREL00.RMP", 23, 0, "SFREL00_invalid_spawn"},
		{"waypoint enabled", "ROUTES/SFREL00.RMP", 5*24 + 23, 1, "SFREL00_invalid_spawn"},
		{"wrong offset", "TERRAIN/SFROOM.TAB", 4 * 15, 1, "terrain_tab_offsets_invalid"},
		{"missing terminator", "TERRAIN/SFROOM.PCK", 16*1282 - 1, 0, "SFROOM_bad_dense_frame"},
		{"missing boundary", "TERRAIN/SFROOM.PCK", 8*1282 + 1 + 16, 7, "SFROOM_missing_or_repeated_deck_art"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fixture := extractionFixture()
			fixture[data+tc.file][tc.offset] = tc.value
			if err := auditExtraction(fixture); err == nil || !strings.HasPrefix(err.Error(), tc.want) {
				t.Fatalf("expected %s, got %v", tc.want, err)
			}
		})
	}
}
