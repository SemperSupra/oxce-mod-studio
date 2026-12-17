package main

import (
	"archive/zip"
	"bytes"
	"os"
	"strings"
	"testing"
)

// A source-shape fixture: acceptance of the explicit stock font dependency is
// deliberately checked before the unchanged map-format gate. No native run.
func stockFontFixture(font string, extras map[string][]byte) []byte {
	files := map[string][]byte{}
	for _, p := range essential {
		if !strings.Contains(p, "sf-fonts.") {
			files[p] = []byte{1}
		}
	}
	files[mod+"metadata.yml"] = []byte("id: signal-frontier\nisMaster: true\nmaster: \"\"\nloadResources:\n  - SF_ORIGINAL\n")
	var rules strings.Builder
	for _, key := range allSections {
		rules.WriteString(key + ": {}\n")
	}
	files[mod+"Ruleset/11-display.rul"] = []byte(font + "\n" + rules.String())
	for p, b := range extras {
		files[p] = b
	}
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for p, b := range files {
		w, _ := z.Create(p)
		w.Write(b)
	}
	z.Close()
	return buf.Bytes()
}

func TestStockCommonFontDependency(t *testing.T) {
	r := audit(stockFontFixture("fontName: Font.dat", nil))
	if !strings.HasPrefix(r.FirstFailure, "map_binary_or_floor_mismatch:") || r.RealEngine != "NOT_RUN" {
		t.Fatal(r)
	}
	if !strings.Contains(strings.Join(r.Checks, ","), "stock_common_font_declared_runtime_unverified") {
		t.Fatal(r)
	}
}

func TestStockCommonFontRejectsReplacement(t *testing.T) {
	cases := []struct {
		name, font string
		extras     map[string][]byte
	}{
		{"missing", "", nil},
		{"old font", "fontName: sf-fonts.yml", nil},
		{"duplicate", "fontName: Font.dat", map[string][]byte{mod + "Ruleset/90-font.rul": []byte("fontName: sf-fonts.yml\n")}},
		{"config shadow", "fontName: Font.dat", map[string][]byte{data + "Language/FONT.DAT": {1}}},
		{"atlas shadow", "fontName: Font.dat", map[string][]byte{mod + "Language/fontsmall.PNG": {1}}},
		{"unused old atlas", "fontName: Font.dat", map[string][]byte{mod + "Language/sf-fonts.png": {1}}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := audit(stockFontFixture(c.font, c.extras))
			if r.Status != "SOURCE_REJECTED" || !(strings.Contains(r.FirstFailure, "font") || strings.Contains(r.FirstFailure, "Font")) {
				t.Fatal(r)
			}
		})
	}
}

func TestActualDisplaySelectsStockFont(t *testing.T) {
	b, e := os.ReadFile("../../user/mods/signal-frontier/Ruleset/11-display.rul")
	if e != nil {
		t.Fatal(e)
	}
	if !strings.HasPrefix(string(b), "fontName: Font.dat\n") {
		t.Fatal("display must select stock common font")
	}
}
