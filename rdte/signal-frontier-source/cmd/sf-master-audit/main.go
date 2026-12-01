// Command sf-master-audit performs independent read-only original-master ZIP
// source-format and reference checks. No change to engine or held mission rules.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path"
	"regexp"
	"sort"
	"strings"
)

const (
	mod  = "user/mods/signal-frontier/"
	data = "data/SF_ORIGINAL/"
)

var rootKey = regexp.MustCompile(`(?m)^([A-Za-z][A-Za-z0-9]*):`)
var allSections = []string{"countries", "regions", "startingBase", "facilities", "items", "invs", "research", "extraSprites", "interfaces", "globe", "musics", "alienRaces", "alienItemLevels", "armors", "soldiers", "units", "crafts", "alienMissions"}
var missionSections = []string{"terrains", "mapScripts", "alienDeployments"}
var essential = []string{mod + "metadata.yml", mod + "Language/en-US.yml", mod + "SoldierName/sf-names.nam", data + "MAPS/SF_ROOM10.MAP", data + "MAPS/SFBASE00.MAP", data + "ROUTES/SF_ROOM10.RMP", data + "TERRAIN/SFROOM.MCD", data + "TERRAIN/SFROOM.PCK", data + "TERRAIN/SFROOM.TAB", data + "GEODATA/LOFTEMPS.DAT", data + "GEODATA/PALETTES.DAT", data + "GEOGRAPH/BACK01.SCR", data + "UFOGRAPH/TAC00.SCR", data + "UNITS/SFSURVEY.PCK", data + "UNITS/SFSURVEY.TAB", data + "UNITS/SFPROBE.PCK", data + "UNITS/SFPROBE.TAB", data + "SOUND/gmgeo1.wav",
	// Direct stock Mod.cpp resource consumers and core UI/fallback assets.
	data + "GEODATA/BACKPALS.DAT",
	data + "GEODATA/INTERWIN.DAT",
	data + "GEODATA/SCANG.DAT",
	data + "GEOGRAPH/BASEBITS.PCK",
	data + "GEOGRAPH/BASEBITS.TAB",
	data + "GEOGRAPH/INTICON.PCK",
	data + "GEOGRAPH/INTICON.TAB",
	data + "GEOGRAPH/TEXTURE.DAT",
	data + "GEOGRAPH/GEOBORD.SCR",
	data + "GEOGRAPH/BACK06.SCR",
	data + "GEOGRAPH/BACK07.SCR",
	data + "UFOGRAPH/SPICONS.DAT",
	data + "UFOGRAPH/CURSOR.PCK",
	data + "UFOGRAPH/CURSOR.TAB",
	data + "UFOGRAPH/SMOKE.PCK",
	data + "UFOGRAPH/SMOKE.TAB",
	data + "UFOGRAPH/HIT.PCK",
	data + "UFOGRAPH/HIT.TAB",
	data + "UFOGRAPH/X1.PCK",
	data + "UFOGRAPH/X1.TAB",
	data + "UFOGRAPH/MEDIBITS.DAT",
	data + "UFOGRAPH/DETBLOB.DAT",
	data + "UFOGRAPH/ICONS.PCK",
	data + "UFOGRAPH/UNIBORD.PCK",
	data + "UFOGRAPH/TAC01.SCR",
	data + "TERRAIN/BLANKS.PCK",
	data + "TERRAIN/BLANKS.TAB",
	data + "TERRAIN/BLANKS.MCD",
	data + "UNITS/BIGOBS.PCK",
	data + "UNITS/BIGOBS.TAB",
	data + "UNITS/FLOOROB.PCK",
	data + "UNITS/FLOOROB.TAB",
	data + "UNITS/HANDOB.PCK",
	data + "UNITS/HANDOB.TAB",
}

type Receipt struct {
	Format         string   `json:"format"`
	ZipSHA256      string   `json:"zipSha256"`
	FileCount      int      `json:"fileCount"`
	Checks         []string `json:"checks"`
	FirstFailure   string   `json:"firstFailure,omitempty"`
	MissingMission []string `json:"missingMission,omitempty"`
	Status         string   `json:"status"`
	RealEngine     string   `json:"realEngine"`
	Gameplay       string   `json:"gameplay"`
}

func result() Receipt {
	return Receipt{Format: "signal-frontier/master-source-audit/v1", Checks: []string{}, MissingMission: []string{}, RealEngine: "NOT_RUN", Gameplay: "NOT_RUN"}
}
func audit(archive []byte) Receipt {
	r := result()
	sum := sha256.Sum256(archive)
	r.ZipSHA256 = hex.EncodeToString(sum[:])
	fail := func(s string) Receipt { r.FirstFailure = s; r.Status = "SOURCE_REJECTED"; return r }
	z, e := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if e != nil {
		return fail("bad_zip: " + e.Error())
	}
	items := map[string][]byte{}
	folds := map[string]bool{}
	for _, f := range z.File {
		n := f.Name
		if f.FileInfo().IsDir() || f.Mode()&os.ModeSymlink != 0 || strings.Contains(n, "\\") || path.IsAbs(n) || path.Clean(n) != n || strings.HasPrefix(n, "../") || !(strings.HasPrefix(n, mod) || strings.HasPrefix(n, data)) {
			return fail("unexpected_or_unsafe_path: " + n)
		}
		if folds[strings.ToLower(n)] {
			return fail("duplicate_or_case_collision: " + n)
		}
		folds[strings.ToLower(n)] = true
		if f.UncompressedSize64 > 256<<20 {
			return fail("unbounded_resource: " + n)
		}
		rd, e := f.Open()
		if e != nil {
			return fail("resource_open_error: " + n)
		}
		b, e := io.ReadAll(io.LimitReader(rd, 256<<20+1))
		closeE := rd.Close()
		if e != nil || closeE != nil || len(b) != int(f.UncompressedSize64) {
			return fail("resource_crc_or_length: " + n)
		}
		items[n] = b
	}
	r.FileCount = len(items)
	r.Checks = append(r.Checks, "zip_paths_unique_crc_and_sizes")
	for _, p := range essential {
		if _, ok := items[p]; !ok {
			return fail("missing_native_resource: " + p)
		}
	}
	r.Checks = append(r.Checks, "essential_native_resources_present")
	metadata := string(items[mod+"metadata.yml"])
	for _, token := range []string{"id: signal-frontier", "isMaster: true", "master: \"\"", "  - SF_ORIGINAL"} {
		if !strings.Contains(metadata, token) {
			return fail("metadata_contract_missing: " + token)
		}
	}
	r.Checks = append(r.Checks, "standalone_original_master_identity")
	sections := map[string]bool{}
	rulesPaths := []string{}
	for n := range items {
		if strings.HasPrefix(n, mod+"Ruleset/") && strings.HasSuffix(n, ".rul") {
			rulesPaths = append(rulesPaths, n)
		}
	}
	sort.Strings(rulesPaths)
	for _, p := range rulesPaths {
		for _, m := range rootKey.FindAllStringSubmatch(string(items[p]), -1) {
			if sections[m[1]] {
				return fail("duplicate_ruleset_section: " + m[1])
			}
			sections[m[1]] = true
		}
	}
	for _, key := range allSections {
		if !sections[key] {
			return fail("missing_core_ruleset_section: " + key)
		}
	}
	r.Checks = append(r.Checks, "nonmission_ruleset_sections_present")
	// Use the pinned stock common font rather than generating a duplicate.
	// These are source-shape checks, not effective VFS or font rendering proof.
	if !sections["fontName"] || !regexp.MustCompile(`(?m)^fontName:[ \t]*Font\.dat[ \t]*(?:#[^\r\n]*)?\r?$`).Match(items[mod+"Ruleset/11-display.rul"]) {
		return fail("stock_common_font_selection_missing")
	}
	for n := range items {
		low := strings.ToLower(n)
		for _, prefix := range []string{mod, data} {
			if strings.HasPrefix(low, strings.ToLower(prefix)+"language/") {
				base := path.Base(low)
				if base == "font.dat" || strings.HasPrefix(base, "sf-fonts.") || (strings.HasPrefix(base, "font") && strings.HasSuffix(base, ".png")) {
					return fail("stock_common_font_shadow_or_duplicate: " + n)
				}
			}
		}
	}
	r.Checks = append(r.Checks, "stock_common_font_declared_runtime_unverified")
	mapCheck := func(n string) bool {
		b := items[data+"MAPS/"+n]
		if len(b) != 403 || !bytes.Equal(b[:3], []byte{10, 10, 1}) {
			return false
		}
		hasDoor, hasWall, hasCover := false, false, false
		for j := 0; j < 100; j++ {
			floor, wallN, wallW, obj := b[3+j*4], b[4+j*4], b[5+j*4], b[6+j*4]
			if floor != 1 {
				return false
			}
			if n == "SFBASE00.MAP" {
				if wallN != 0 || wallW != 0 || obj != 0 {
					return false
				}
				continue
			}
			for _, id := range []byte{wallN, wallW, obj} {
				if id > 6 {
					return false
				}
			}
			if wallN == 3 {
				hasWall = true
			}
			if wallW == 2 {
				hasWall = true
			}
			if wallW == 4 {
				hasDoor = true
			}
			if obj == 5 || obj == 6 {
				hasCover = true
			}
		}
		if n == "SF_ROOM10.MAP" {
			if !(hasDoor && hasWall && hasCover) {
				return false
			}
			if b[3+4*(3*10+3)+3] != 5 || b[3+4*(6*10+6)+3] != 6 || b[3+4*(1*10+5)+2] != 4 {
				return false
			}
		}
		return true
	}
	for _, n := range []string{"SF_ROOM10.MAP", "SFBASE00.MAP"} {
		if !mapCheck(n) {
			return fail("map_binary_or_floor_mismatch: " + n)
		}
	}
	r.Checks = append(r.Checks, "base_and_mission_map_100_tiles")
	route := items[data+"ROUTES/SF_ROOM10.RMP"]
	if len(route) != 6*24 {
		return fail("route_node_count_mismatch")
	}
	used := map[uint16]bool{}
	for i := 0; i < 6; i++ {
		y, x := route[i*24], route[i*24+1]
		if x >= 10 || y >= 10 {
			return fail("route_node_outside_map")
		}
		xy := uint16(x)<<8 | uint16(y)
		if used[xy] {
			return fail("duplicate_route_node")
		}
		used[xy] = true
		if route[i*24+23] != func() byte {
			if i < 4 {
				return 1
			}
			return 0
		}() {
			return fail("spawn_weight_mismatch")
		}
	}
	r.Checks = append(r.Checks, "route_nodes_unique_in_bounds_spawn_weight")
	mcd := items[data+"TERRAIN/SFROOM.MCD"]
	if len(mcd) != 7*62 || mcd[62+59] != 1 || mcd[62+39] != 4 {
		return fail("original_SFROOM_floor_not_walkable_start")
	}
	loft := items[data+"GEODATA/LOFTEMPS.DAT"]
	if len(loft) != 69*32 {
		return fail("loft_size_not_69_templates")
	}
	nonzero := false
	for _, b := range loft[:64*32] {
		if b != 0 {
			nonzero = true
			break
		}
	}
	if !nonzero {
		return fail("original_LOFT_base_all_zero")
	}
	tab := items[data+"TERRAIN/SFROOM.TAB"]
	pck := items[data+"TERRAIN/SFROOM.PCK"]
	if len(tab) != 7*4 {
		return fail("terrain_tab_not_7_offsets")
	}
	prev := -1
	for i := 0; i < 7; i++ {
		off := int(binary.LittleEndian.Uint32(tab[4*i:]))
		if off <= prev || off >= len(pck) {
			return fail("terrain_tab_offsets_invalid")
		}
		prev = off
	}
	r.Checks = append(r.Checks, "distinct_SFROOM_mcd_loft_and_tab")

	// No routing around the exact tool refusal: missing native mission rules is
	// a classified hold, not a source test success or real-engine proof.
	for _, s := range missionSections {
		if !sections[s] {
			r.MissingMission = append(r.MissingMission, s)
		}
	}
	hasCraftBinding := false
	for _, p := range rulesPaths {
		if strings.Contains(string(items[p]), "battlescapeTerrainData:") {
			hasCraftBinding = true
			break
		}
	}
	if !hasCraftBinding {
		r.MissingMission = append(r.MissingMission, "craft.battlescapeTerrainData")
	}
	if len(r.MissingMission) > 0 {
		r.Status = "SOURCE_FORMAT_PASS_MISSION_BINDING_HELD"
		r.FirstFailure = "mission_binding_not_present"
		return r
	}
	r.Status = "SOURCE_FORMAT_PASS_RUNTIME_UNVERIFIED"
	return r
}
func main() {
	file := flag.String("zip", "", "Signal Frontier source candidate ZIP")
	flag.Parse()
	if *file == "" || flag.NArg() > 0 {
		fmt.Fprintln(os.Stderr, "-zip file required")
		os.Exit(2)
	}
	b, e := os.ReadFile(*file)
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(2)
	}
	r := audit(b)
	json.NewEncoder(os.Stdout).Encode(r)
	if r.Status == "SOURCE_REJECTED" {
		os.Exit(2)
	}
	if r.Status == "SOURCE_FORMAT_PASS_MISSION_BINDING_HELD" {
		os.Exit(3)
	}
	if r.RealEngine == "NOT_RUN" {
		os.Exit(4)
	}
	if r.Status == "" {
		panic(errors.New("unclassified audit result"))
	}
}
