package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

func TestMapBinaryAndNoClobber(t *testing.T) {
	a, b := generate(), generate()
	if len(a) != 403 || !bytes.Equal(a, b) {
		t.Fatal("bad map size/bytes")
	}
	if !bytes.Equal(a[:3], []byte{10, 10, 1}) {
		t.Fatal("bad dimensions")
	}
	for i := 0; i < 100; i++ {
		if !bytes.Equal(a[3+4*i:7+4*i], []byte{1, 0, 0, 0}) {
			t.Fatal("bad floor", i)
		}
	}
	p := filepath.Join(t.TempDir(), "SFBASE00.MAP")
	if e := write(p, a); e != nil {
		t.Fatal(e)
	}
	if e := write(p, b); e == nil {
		t.Fatal("overwrote")
	}
	r, e := os.ReadFile(p)
	if e != nil || !bytes.Equal(r, a) {
		t.Fatal("mutated")
	}
}

func TestOriginalBaseMapPinnedDigest(t *testing.T) {
    got := sha256.Sum256(generate())
    if hex.EncodeToString(got[:]) != "0b2334c37796d2dacf62ab8cb34ab374eb791fa29742ce36603f7c82585c3f71" {
        t.Fatalf("original asset bytes changed: %x", got)
    }
}
