package main

import (
	"archive/zip"
	"bytes"
	"testing"
)

// A source-only presence test, not a reconstruction of OXCE's VFS or loader.
func TestStockStartupResourceOmissionsFailClosed(t *testing.T) {
	for _, required := range []string{
		"GEODATA/BACKPALS.DAT", "GEODATA/INTERWIN.DAT", "GEODATA/SCANG.DAT",
		"GEOGRAPH/BASEBITS.PCK", "GEOGRAPH/BASEBITS.TAB", "GEOGRAPH/INTICON.PCK", "GEOGRAPH/INTICON.TAB",
		"GEOGRAPH/TEXTURE.DAT", "GEOGRAPH/GEOBORD.SCR", "GEOGRAPH/BACK06.SCR", "GEOGRAPH/BACK07.SCR",
		"UFOGRAPH/SPICONS.DAT", "UFOGRAPH/CURSOR.PCK", "UFOGRAPH/CURSOR.TAB",
		"UFOGRAPH/SMOKE.PCK", "UFOGRAPH/SMOKE.TAB", "UFOGRAPH/HIT.PCK", "UFOGRAPH/HIT.TAB",
		"UFOGRAPH/X1.PCK", "UFOGRAPH/X1.TAB", "UFOGRAPH/MEDIBITS.DAT", "UFOGRAPH/DETBLOB.DAT",
		"UFOGRAPH/ICONS.PCK", "UFOGRAPH/UNIBORD.PCK", "UFOGRAPH/TAC01.SCR",
		"TERRAIN/BLANKS.PCK", "TERRAIN/BLANKS.TAB", "TERRAIN/BLANKS.MCD",
		"UNITS/BIGOBS.PCK", "UNITS/BIGOBS.TAB", "UNITS/FLOOROB.PCK", "UNITS/FLOOROB.TAB", "UNITS/HANDOB.PCK", "UNITS/HANDOB.TAB",
	} {
		t.Run(required, func(t *testing.T) {
			var b bytes.Buffer
			z := zip.NewWriter(&b)
			for _, p := range essential {
				if p == data+required {
					continue
				}
				w, e := z.Create(p)
				if e != nil {
					t.Fatal(e)
				}
				if _, e = w.Write([]byte{1}); e != nil {
					t.Fatal(e)
				}
			}
			if e := z.Close(); e != nil {
				t.Fatal(e)
			}
			r := audit(b.Bytes())
			if r.Status != "SOURCE_REJECTED" || r.FirstFailure != "missing_native_resource: "+data+required || r.RealEngine != "NOT_RUN" {
				t.Fatal(r)
			}
		})
	}
}
