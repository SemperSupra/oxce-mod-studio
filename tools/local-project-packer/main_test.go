package main

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	root := t.TempDir()
	input := filepath.Join(root, "input")
	if err := os.MkdirAll(filepath.Join(input, "sub"), 0700); err != nil {
		t.Fatal(err)
	}
	want := []byte{0, 1, 2, 255}
	if err := os.WriteFile(filepath.Join(input, "sub", "sample.bin"), want, 0600); err != nil {
		t.Fatal(err)
	}
	archive := filepath.Join(root, "bundle.zip")
	if err := pack(input, archive); err != nil {
		t.Fatal(err)
	}
	if err := pack(input, archive); err == nil {
		t.Fatal("overwrote archive")
	}
	if err := pack(input, filepath.Join(input, "inside.zip")); err == nil {
		t.Fatal("accepted nested output")
	}
	if err := verify(archive, ""); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(root, "restored")
	if err := verify(archive, dest); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(filepath.Join(dest, "sub", "sample.bin"))
	if err != nil || string(got) != string(want) {
		t.Fatal("round trip mismatch", err)
	}
	if err := verify(archive, dest); err == nil {
		t.Fatal("overwrote destination")
	}
}
func TestUnsafeNames(t *testing.T) {
	for _, name := range []string{"../escape", "/absolute", "a\\b", "C:/file", ".git/config", "a/CON.txt", "a//b", "a."} {
		if safeName(name) == nil {
			t.Errorf("accepted %q", name)
		}
	}
	hash := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	if validateNames([]record{{"a", 1, hash}, {"a/b", 1, hash}}) == nil {
		t.Fatal("accepted file/directory collision")
	}
}
func TestUnlistedEntryRejected(t *testing.T) {
	file := filepath.Join(t.TempDir(), "bad.zip")
	out, err := os.Create(file)
	if err != nil {
		t.Fatal(err)
	}
	z := zip.NewWriter(out)
	m, err := z.Create("manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = m.Write([]byte(`{"format":"oxce-local-files/v1","files":[]}`)); err != nil {
		t.Fatal(err)
	}
	if _, err = z.Create("../outside"); err != nil {
		t.Fatal(err)
	}
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	if err = out.Close(); err != nil {
		t.Fatal(err)
	}
	if verify(file, filepath.Join(filepath.Dir(file), "out")) == nil {
		t.Fatal("accepted extra entry")
	}
}
