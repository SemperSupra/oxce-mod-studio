package main

import (
	"bytes"
	"fmt"
	"testing"
)

func TestQuietPanelsAreRoleSpecificAndClear(t *testing.T) {
	a := outputs()
	for role, name := range []string{"BACK01", "BACK13", "BACK17", "BACK06", "BACK16"} {
		t.Run(name, func(t *testing.T) {
			b := a[fmt.Sprintf("GEOGRAPH/%s.SCR", name)]
			if len(b) != 320*200 || !bytes.Equal(b, quietPanel(role)) {
				t.Fatal("panel dimensions or selected resource")
			}
			for y := 3; y < 197; y++ {
				for x := 3; x < 317; x++ {
					if b[y*320+x] != 0xE9 {
						t.Fatalf("decoration intrudes at %d,%d", x, y)
					}
				}
			}
			if bytes.Equal(b, screen(320, 200, role)) {
				t.Fatal("diagnostic reticle was not replaced")
			}
		})
	}
	if bytes.Equal(quietPanel(0), quietPanel(1)) || bytes.Equal(quietPanel(1), quietPanel(2)) {
		t.Fatal("role marks indistinguishable")
	}
	if !bytes.Equal(a["GEOGRAPH/BACK00.SCR"], screen(320, 200, 0)) ||
		!bytes.Equal(a["UFOGRAPH/TAC00.SCR"], quietPanel(5)) {
		t.Fatal("unexpected main-menu or tactical background")
	}
}
