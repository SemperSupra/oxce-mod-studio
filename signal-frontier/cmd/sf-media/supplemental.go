// Original game-native resource coverage: 512-frame PCK/TAB sprites and
// independently generated 8-bit legacy background/palette formats.
// The full stock engine dependency graph remains unverified.
package main

import (
	"fmt"
)

func supplemental() map[string][]byte {
	r := map[string][]byte{
		"GEOGRAPH/BACK00.SCR":  screen(320, 200, 0),
		"GEOGRAPH/BACK01.SCR":  screen(320, 200, 3),
		"GEOGRAPH/BACK02.SCR":  screen(320, 200, 7),
		"GEOGRAPH/BACK03.SCR":  screen(320, 200, 11),
		"UFOGRAPH/TAC00.SCR":   quietPanel(5),
		"GEODATA/PALETTES.DAT": resourcePalette(),
		"GEODATA/BACKPALS.DAT": backgroundPalettes(),
		"GEODATA/INTERWIN.DAT": screen(160, 600, 2),
		"GEODATA/SCANG.DAT":    make([]byte, 16),
	}
	for _, item := range []struct{ name, kind string }{{"SFSURVEY", "surveyor"}, {"SFPROBE", "probe"}, {"BIGOBS", "bigobs"}, {"FLOOROB", "floorob"}, {"HANDOB", "handob"}} {
		pck, tab := spriteSet(item.kind)
		r[fmt.Sprintf("UNITS/%s.PCK", item.name)] = pck
		r[fmt.Sprintf("UNITS/%s.TAB", item.name)] = tab
	}
	for p, b := range loaderResources() {
		r[p] = b
	}
	for role, name := range []string{"BACK02", "BACK05", "BACK07", "BACK14"} {
		r["GEOGRAPH/"+name+".SCR"] = baseBackdrop(role + 1)
	}
	// Dense text-bearing screens use a quiet role-specific panel. Keep the
	// other backgrounds, stock hit areas, palettes and game rules intact.
	// SoldierInfoState explicitly uses BACK06 rather than interface background.
	for role, name := range []string{"BACK01", "BACK13", "BACK17", "BACK06", "BACK16"} {
		r["GEOGRAPH/"+name+".SCR"] = quietPanel(role)
	}
	return r
}
