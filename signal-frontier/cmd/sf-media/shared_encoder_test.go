package main

import (
	"bytes"
	"testing"

	"github.com/SemperSupra/oxce-mod-studio/signal-frontier/pkg/oxceasset"
)

// Keep production dense bytes stable in R1, but measure the shared compact
// encoder on real SF frames rather than extrapolating from synthetic samples.
func TestCompactAssetReencodingPreservesAllSourcePixels(t *testing.T) {
	totalDense, totalCompact := 0, 0
	for _, kind := range []string{"surveyor", "probe", "bigobs", "floorob", "handob"} {
		dense, tab := spriteSet(kind)
		compact, ctab, e := oxceasset.EncodePCK(spriteWidth, spriteHeight, 512, oxceasset.Compact, func(n int) []byte { f := artFrame(kind, n); return f[:] })
		if e != nil {
			t.Fatal(e)
		}
		before, e := decodeControlSheet(dense, tab, 512)
		if e != nil {
			t.Fatal(e)
		}
		after, e := decodeControlSheet(compact, ctab, 512)
		if e != nil {
			t.Fatal(e)
		}
		for n := range before {
			if !bytes.Equal(before[n], after[n]) {
				t.Fatalf("%s frame %d changed", kind, n)
			}
		}
		if len(compact) >= len(dense) {
			t.Fatal("no compact gain", kind)
		}
		totalDense += len(dense)
		totalCompact += len(compact)
		t.Logf("%s 512 frames pixel-identical; PCK bytes %d -> %d", kind, len(dense), len(compact))
	}
	t.Logf("total 2560 source frames: %d -> %d PCK bytes; NOT applied to production", totalDense, totalCompact)
}
