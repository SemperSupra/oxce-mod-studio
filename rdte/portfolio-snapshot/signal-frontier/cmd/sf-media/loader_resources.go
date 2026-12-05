// Additional original, source-generated legacy resource formats needed by
// pinned stock OXCE loader paths. These are test assets, not native proof.
package main

import (
	"fmt"

	"github.com/SemperSupra/oxce-mod-studio/rdte/portfolio-snapshot/signal-frontier/pkg/oxceasset"
)

// A single transparent 320x200 legacy Surface::loadSpk frame: skip 32000 words.
func transparentSPK() []byte { return []byte{0xff, 0xff, 0x00, 0x7d} }

// Frames are synthetic transparent source data in original 32-bit TAB syntax.
func transparentPCK(frames int) ([]byte, []byte) {
	blank := make([]byte, spritePixels)
	pck, tab, err := oxceasset.EncodePCK(spriteWidth, spriteHeight, frames, oxceasset.Compact, func(int) []byte { return blank })
	if err != nil {
		panic(err)
	}
	return pck, tab
}

func loaderResources() map[string][]byte {
	result := map[string][]byte{
		"GEOGRAPH/GEOBORD.SCR":  screen(320, 200, 5),
		"GEOGRAPH/TEXTURE.DAT":  screen(32, 32, 2),
		"GEOGRAPH/GRAPHS.SPK":   graphNavigation(),
		"UFOGRAPH/SPICONS.DAT":  screen(32, 48, 11),
		"UFOGRAPH/MEDIBITS.DAT": screen(52, 58, 9),
		"UFOGRAPH/DETBLOB.DAT":  screen(16, 16, 4),
		"UFOGRAPH/TAC01.SCR":    transparentSPK(),
	}
	// The original game UI uses twenty named backdrop resources.
	// Four existed already; do not replace or mutate their source.
	for n := 4; n < 20; n++ {
		result[fmt.Sprintf("GEOGRAPH/BACK%02d.SCR", n)] = screen(320, 200, n*3)
	}
	for _, name := range []string{"SMOKE", "HIT", "X1"} {
		pck, tab := transparentPCK(512)
		result["UFOGRAPH/"+name+".PCK"] = pck
		result["UFOGRAPH/"+name+".TAB"] = tab
	}
	for _, name := range []string{"DETBORD.PCK", "DETBORD2.PCK", "MEDIBORD.PCK", "SCANBORD.PCK", "UNIBORD.PCK"} {
		result["UFOGRAPH/"+name] = transparentSPK()
	}
	for name, content := range nativeControls() {
		result[name] = content
	}
	return result
}
