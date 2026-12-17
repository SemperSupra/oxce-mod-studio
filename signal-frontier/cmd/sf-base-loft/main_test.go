package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

func TestExact64OriginalBaseTemplates(t *testing.T) {
	a, b := generate(), generate()
	if len(a) != 2048 || !bytes.Equal(a, b) {
		t.Fatal("wrong length/nondeterministic")
	}
	for y := 0; y < 16; y++ {
		if got := binary.LittleEndian.Uint16(a[1*32+y*2:]); got != func() uint16 {
			if y == 0 {
				return 0xffff
			}
			return 0
		}() {
			t.Fatal("north", y)
		}
		if got := binary.LittleEndian.Uint16(a[2*32+y*2:]); got != 0x8000 {
			t.Fatal("west", y)
		}
		if got := binary.LittleEndian.Uint16(a[3*32+y*2:]); got != 0xffff {
			t.Fatal("solid", y)
		}
		if got := binary.LittleEndian.Uint16(a[4*32+y*2:]); got != func() uint16 {
			if y >= 4 && y < 12 {
				return 0x0ff0
			}
			return 0
		}() {
			t.Fatal("center", y)
		}
	}
	for i := 5 * 32; i < len(a); i++ {
		if a[i] != 0 {
			t.Fatal("reserved slot not empty")
		}
	}
}
func TestNoClobber(t *testing.T) {
	p := filepath.Join(t.TempDir(), "base.dat")
	if e := publish(p, generate()); e != nil {
		t.Fatal(e)
	}
	if e := publish(p, []byte{1}); e == nil {
		t.Fatal("overwrote")
	}
	b, e := os.ReadFile(p)
	if e != nil || len(b) != 2048 {
		t.Fatal("changed prior output")
	}
}

func TestOriginalLoftPinnedDigest(t *testing.T) {
	got := sha256.Sum256(generate())
	if hex.EncodeToString(got[:]) != "e556bb032690bb8ec3cd1917f20efa90948f8b6264823efdcf778e7281127fee" {
		t.Fatalf("original asset bytes changed: %x", got)
	}
}
