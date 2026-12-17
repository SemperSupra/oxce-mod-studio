package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func fixture(t *testing.T) (string, string, manifest) {
	t.Helper()
	base := t.TempDir()
	src := filepath.Join(base, "src")
	data := map[string][]byte{
		"user/mods/signal-frontier/metadata.yml":        []byte("id: signal-frontier\nisMaster: true\nmaster: \"\"\nloadResources:\n  - SF_ORIGINAL\n"),
		"user/mods/signal-frontier/Ruleset/10-core.rul": []byte("terrains: []\n"),
		"user/mods/signal-frontier/Language/en-US.yml":  []byte("en-US: {}\n"),
		"data/SF_ORIGINAL/MAPS/SF_ROOM10.MAP":           make([]byte, 403),
		"data/SF_ORIGINAL/ROUTES/SF_ROOM10.RMP":         make([]byte, 144),
		"data/SF_ORIGINAL/TERRAIN/SFROOM.MCD":           make([]byte, 62),
		"data/SF_ORIGINAL/TERRAIN/SFROOM.PCK":           []byte{0, 255},
		"data/SF_ORIGINAL/TERRAIN/SFROOM.TAB":           []byte{0, 0, 0, 0},
		"data/SF_ORIGINAL/GEODATA/LOFTEMPS.DAT":         make([]byte, 2048),
	}
	m := manifest{Format: contract, Engine: pinnedEngine, MasterID: masterID}
	for p, b := range data {
		file := filepath.Join(src, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, b, 0644); err != nil {
			t.Fatal(err)
		}
		h := sha256.Sum256(b)
		m.Files = append(m.Files, asset{Path: p, SHA256: hex.EncodeToString(h[:]), Approval: "APPROVED_ORIGINAL", SourceRef: "private-source-review-abc"})
	}
	manifestPath := filepath.Join(base, "admission.json")
	saveManifest(t, manifestPath, m)
	return src, manifestPath, m
}
func saveManifest(t *testing.T, p string, m manifest) {
	t.Helper()
	b, e := json.MarshalIndent(m, "", "  ")
	if e != nil {
		t.Fatal(e)
	}
	if e = os.WriteFile(p, b, 0600); e != nil {
		t.Fatal(e)
	}
}
func reject(t *testing.T, change func(src, manifestPath string, m *manifest)) {
	t.Helper()
	src, mp, m := fixture(t)
	change(src, mp, &m)
	saveManifest(t, mp, m)
	out := filepath.Join(filepath.Dir(src), "should-not-exist.zip")
	if _, err := stage(src, mp, out); err == nil {
		t.Fatal("unauthorized or incomplete candidate accepted")
	}
	if _, err := os.Stat(out); !os.IsNotExist(err) {
		t.Fatalf("candidate artifact was created on failure: %v", err)
	}
}
func TestStagingDeterministicAndSourceExact(t *testing.T) {
	src, mp, m := fixture(t)
	base := filepath.Dir(src)
	outA, outB := filepath.Join(base, "a.zip"), filepath.Join(base, "b.zip")
	a, err := stage(src, mp, outA)
	if err != nil {
		t.Fatal(err)
	}
	b, err := stage(src, mp, outB)
	if err != nil {
		t.Fatal(err)
	}
	if a.SHA256 != b.SHA256 || a.Files != len(m.Files) || b.Files != a.Files {
		t.Fatalf("not reproducible: %+v %+v", a, b)
	}
	if a.StagingGrade != "SOURCE_ADMITTED_CANDIDATE_ONLY" || a.NativeGameplay != "NOT_RUN" || a.DynamicVFS != "NOT_VERIFIED" {
		t.Fatalf("overclaim: %+v", a)
	}
	bytesA, err := os.ReadFile(outA)
	if err != nil {
		t.Fatal(err)
	}
	bytesB, err := os.ReadFile(outB)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(bytesA, bytesB) {
		t.Fatal("ZIP bytes drift")
	}
	z, err := zip.OpenReader(outA)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if len(z.File) != len(m.Files) {
		t.Fatalf("ZIP entries %d", len(z.File))
	}
	for i, zf := range z.File {
		if i > 0 && z.File[i-1].Name >= zf.Name {
			t.Fatal("noncanonical ZIP order")
		}
		found := false
		for _, e := range m.Files {
			if e.Path == zf.Name {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("unmanifested ZIP member %s", zf.Name)
		}
	}
}
func TestRejectNoRights(t *testing.T) {
	reject(t, func(_, _ string, m *manifest) { m.Files[0].Approval = "PENDING" })
}
func TestRejectMissingSourceRef(t *testing.T) {
	reject(t, func(_, _ string, m *manifest) { m.Files[0].SourceRef = "" })
}
func TestRejectHashMismatch(t *testing.T) {
	reject(t, func(_, _ string, m *manifest) { m.Files[0].SHA256 = strings.Repeat("0", 64) })
}
func TestRejectPathTraversal(t *testing.T) {
	reject(t, func(_, _ string, m *manifest) { m.Files[0].Path = "../secret" })
}
func TestRejectCaseAlias(t *testing.T) {
	reject(t, func(_, _ string, m *manifest) {
		a := m.Files[0]
		a.Path = strings.ToUpper(a.Path)
		m.Files = append(m.Files, a)
	})
}
func TestRejectWrongEngine(t *testing.T) {
	reject(t, func(_, _ string, m *manifest) { m.Engine = "modified-engine" })
}
func TestRejectUnlistedFile(t *testing.T) {
	reject(t, func(src, _ string, m *manifest) {
		if e := os.WriteFile(filepath.Join(src, "unlisted.bin"), []byte("artifact"), 0644); e != nil {
			t.Fatal(e)
		}
	})
}
func TestRejectMissingRoute(t *testing.T) {
	reject(t, func(_, _ string, m *manifest) {
		kept := m.Files[:0]
		for _, e := range m.Files {
			if !strings.Contains(e.Path, "/ROUTES/") {
				kept = append(kept, e)
			}
		}
		m.Files = kept
	})
}
func TestRejectNonmasterMetadata(t *testing.T) {
	reject(t, func(src, _ string, m *manifest) {
		p := filepath.Join(src, masterPrefix, "metadata.yml")
		b := []byte("id: signal-frontier\nisMaster: true\nmaster: xcom1\nloadResources:\n  - SF_ORIGINAL\n")
		if e := os.WriteFile(p, b, 0644); e != nil {
			t.Fatal(e)
		}
		for i := range m.Files {
			if m.Files[i].Path == masterPrefix+"metadata.yml" {
				h := sha256.Sum256(b)
				m.Files[i].SHA256 = hex.EncodeToString(h[:])
			}
		}
	})
}
func TestRejectSymlink(t *testing.T) {
	reject(t, func(src, _ string, m *manifest) {
		old := filepath.Join(src, "data/SF_ORIGINAL/MAPS/SF_ROOM10.MAP")
		if e := os.Remove(old); e != nil {
			t.Fatal(e)
		}
		if e := os.Symlink(filepath.Join(src, "data/SF_ORIGINAL/ROUTES/SF_ROOM10.RMP"), old); e != nil {
			t.Fatal(e)
		}
	})
}
func TestRejectOutputInsideSource(t *testing.T) {
	src, mp, _ := fixture(t)
	if _, err := stage(src, mp, filepath.Join(src, "candidate.zip")); err == nil {
		t.Fatal("allowing output inside input tree")
	}
}
func TestRejectOutputOverwrite(t *testing.T) {
	src, mp, _ := fixture(t)
	out := filepath.Join(filepath.Dir(src), "candidate.zip")
	if e := os.WriteFile(out, []byte("do-not-overwrite"), 0644); e != nil {
		t.Fatal(e)
	}
	if _, e := stage(src, mp, out); e == nil {
		t.Fatal("overwrote existing output")
	}
	b, e := os.ReadFile(out)
	if e != nil || string(b) != "do-not-overwrite" {
		t.Fatal("existing output mutated")
	}
}

func TestRejectUnrelatedDataRoot(t *testing.T) {
	reject(t, func(src, _ string, m *manifest) {
		name := "data/UNRELATED/Resources/injected.txt"
		file := filepath.Join(src, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			t.Fatal(err)
		}
		b := []byte("admitted-only-by-unreviewed-manifest")
		if err := os.WriteFile(file, b, 0644); err != nil {
			t.Fatal(err)
		}
		h := sha256.Sum256(b)
		m.Files = append(m.Files, asset{Path: name, SHA256: hex.EncodeToString(h[:]), Approval: "APPROVED_ORIGINAL", SourceRef: "opaque-review"})
	})
}

func TestRejectOutputParentSymlinkIntoSource(t *testing.T) {
	src, mp, _ := fixture(t)
	base := filepath.Dir(src)
	link := filepath.Join(base, "out-link")
	if err := os.Symlink(src, link); err != nil {
		t.Skipf("symlinks not supported: %v", err)
	}
	out := filepath.Join(link, "hidden-candidate.zip")
	if _, err := stage(src, mp, out); err == nil {
		t.Fatal("candidate published inside source via symlinked output parent")
	}
	if _, err := os.Stat(filepath.Join(src, "hidden-candidate.zip")); !os.IsNotExist(err) {
		t.Fatalf("source tree contaminated through symlinked output: %v", err)
	}
}

func TestRejectAmbiguousAdmissionJSONKeys(t *testing.T) {
	for _, tc := range []struct{ name, old, replacement string }{
		{"duplicate-engine", "\"engine\": \""+pinnedEngine+"\"", "\"engine\": \"WRONG\", \"engine\": \""+pinnedEngine+"\""},
		{"duplicate-approval", "\"approval\": \"APPROVED_ORIGINAL\"", "\"approval\": \"PENDING\", \"approval\": \"APPROVED_ORIGINAL\""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			src, mp, _ := fixture(t)
			b, err := os.ReadFile(mp)
			if err != nil { t.Fatal(err) }
			poisoned := strings.Replace(string(b), tc.old, tc.replacement, 1)
			if poisoned == string(b) { t.Fatal("manifest fixture anchor missing") }
			if err := os.WriteFile(mp, []byte(poisoned), 0600); err != nil { t.Fatal(err) }
			out := filepath.Join(filepath.Dir(src), "ambiguous.zip")
			_, err = stage(src, mp, out)
			if err == nil || !strings.Contains(err.Error(), "duplicate admission manifest JSON key") {
				t.Fatalf("ambiguous JSON manifest accepted or wrong failure: %v", err)
			}
			if _, err := os.Stat(out); !os.IsNotExist(err) { t.Fatalf("ambiguous candidate created: %v", err) }
		})
	}
}

func TestRejectOversizeAdmissionRecord(t *testing.T) {
	src, mp, _ := fixture(t)
	b, err := os.ReadFile(mp)
	if err != nil { t.Fatal(err) }
	oversized := append(b, []byte(strings.Repeat(" ", 8<<20))...)
	if err := os.WriteFile(mp, oversized, 0600); err != nil { t.Fatal(err) }
	out := filepath.Join(filepath.Dir(src), "oversized.zip")
	_, err = stage(src, mp, out)
	if err == nil || !strings.Contains(err.Error(), "admission manifest exceeds 8MiB") {
		t.Fatalf("oversized trailing whitespace accepted: %v", err)
	}
	if _, err := os.Stat(out); !os.IsNotExist(err) { t.Fatalf("oversized candidate created: %v", err) }
}
