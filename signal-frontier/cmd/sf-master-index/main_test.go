package main

import (
	"os"
	"path/filepath"
	"testing"
)

func source(t *testing.T) (string, sourceRecord) {
	t.Helper()
	root := t.TempDir()
	p := "user/mods/signal-frontier/metadata.yml"
	f := filepath.Join(root, filepath.FromSlash(p))
	if e := os.MkdirAll(filepath.Dir(f), 0755); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(f, []byte("id: signal-frontier\n"), 0600); e != nil {
		t.Fatal(e)
	}
	return root, sourceRecord{Format: "signal-frontier/owner-source-ledger/v1", Files: []declared{{Path: p, Origin: "OWNER_DIRECTED_ORIGINAL", SourceRef: "owner-project-generator@pinned-sha"}}}
}
func TestExactOriginalIndex(t *testing.T) {
	p, r := source(t)
	a, e := buildIndex(p, r)
	if e != nil {
		t.Fatal(e)
	}
	if len(a.Files) != 1 || a.Files[0].Approval != "APPROVED_ORIGINAL" || a.Files[0].SHA256 == "" {
		t.Fatal("bad index")
	}
	b, e := buildIndex(p, r)
	if e != nil || a.Files[0] != b.Files[0] {
		t.Fatal("nondeterministic")
	}
}
func TestRejectMissingUnlistedAndExternal(t *testing.T) {
	p, r := source(t)
	r.Files[0].Origin = "IMPORTED"
	if _, e := buildIndex(p, r); e == nil {
		t.Fatal("import accepted")
	}
	r.Files[0].Origin = "OWNER_DIRECTED_ORIGINAL"
	if e := os.WriteFile(filepath.Join(p, "foreign.bin"), []byte("x"), 0600); e != nil {
		t.Fatal(e)
	}
	if _, e := buildIndex(p, r); e == nil {
		t.Fatal("unlisted accepted")
	}
	os.Remove(filepath.Join(p, "foreign.bin"))
	r.Files[0].Path = "data/UFO/RETAIL.DAT"
	if _, e := buildIndex(p, r); e == nil {
		t.Fatal("retail admitted")
	}
}
func TestRejectDuplicateMissingAndSymlink(t *testing.T) {
	p, r := source(t)
	r.Files = append(r.Files, r.Files[0])
	if _, e := buildIndex(p, r); e == nil {
		t.Fatal("duplicate accepted")
	}
	r.Files = r.Files[:1]
	os.Remove(filepath.Join(p, filepath.FromSlash(r.Files[0].Path)))
	if _, e := buildIndex(p, r); e == nil {
		t.Fatal("missing source accepted")
	}
	f := filepath.Join(p, filepath.FromSlash(r.Files[0].Path))
	if e := os.Symlink("/etc/passwd", f); e == nil {
		if _, e := buildIndex(p, r); e == nil {
			t.Fatal("symlink accepted")
		}
	}
}
