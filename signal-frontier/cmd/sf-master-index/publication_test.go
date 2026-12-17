package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// Run the production CLI in a child process so os.Exit and output handling are
// exercised without replacing main or its filesystem operations with doubles.
func TestMain(m *testing.M) {
	if os.Getenv("SF_MASTER_INDEX_TEST_CLI") == "1" {
		main()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func indexCLI(t *testing.T, root string, ledger sourceRecord, out string) (string, error) {
	t.Helper()
	p := filepath.Join(t.TempDir(), "ledger.json")
	b, err := json.Marshal(ledger)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(p, b, 0600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(os.Args[0], "-source", root, "-ledger", p, "-out", out)
	cmd.Env = append(os.Environ(), "SF_MASTER_INDEX_TEST_CLI=1")
	got, err := cmd.CombinedOutput()
	return string(got), err
}

func makeSymlink(t *testing.T, target, name string) {
	t.Helper()
	if err := os.Symlink(target, name); err != nil {
		t.Skipf("filesystem does not permit symlinks: %v", err)
	}
}

func TestCLINewOutputAndNoClobber(t *testing.T) {
	root, ledger := source(t)
	out := filepath.Join(t.TempDir(), "nested", "index.json")
	if log, err := indexCLI(t, root, ledger, out); err != nil {
		t.Fatalf("fresh output: %v: %s", err, log)
	}
	before, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	var got admission
	if err = json.Unmarshal(before, &got); err != nil || len(got.Files) != 1 {
		t.Fatalf("invalid published index: %v", err)
	}
	if log, err := indexCLI(t, root, ledger, out); err == nil {
		t.Fatalf("existing output overwritten: %s", log)
	}
	after, err := os.ReadFile(out)
	if err != nil || string(after) != string(before) {
		t.Fatal("existing output changed")
	}
	entries, err := os.ReadDir(filepath.Dir(out))
	if err != nil || len(entries) != 1 {
		t.Fatalf("temporary output leaked: %v, %d entries", err, len(entries))
	}
}

func TestCLIRejectsOutputSymlink(t *testing.T) {
	root, ledger := source(t)
	dir := t.TempDir()
	target := filepath.Join(dir, "keep.txt")
	const sentinel = "preserve unrelated bytes\n"
	if err := os.WriteFile(target, []byte(sentinel), 0600); err != nil {
		t.Fatal(err)
	}
	out := filepath.Join(dir, "index.json")
	makeSymlink(t, target, out)
	if log, err := indexCLI(t, root, ledger, out); err == nil {
		t.Fatalf("output symlink accepted: %s", log)
	}
	b, err := os.ReadFile(target)
	if err != nil || string(b) != sentinel {
		t.Fatal("symlink target changed")
	}
}

func TestCLIRejectsOutputAliasIntoSourceBeforeCreatingDirectories(t *testing.T) {
	root, ledger := source(t)
	alias := filepath.Join(t.TempDir(), "source-alias")
	makeSymlink(t, root, alias)
	out := filepath.Join(alias, "not-created", "index.json")
	if log, err := indexCLI(t, root, ledger, out); err == nil {
		t.Fatalf("source alias accepted: %s", log)
	}
	if _, err := os.Lstat(filepath.Join(root, "not-created")); !os.IsNotExist(err) {
		t.Fatalf("source tree mutated before rejection: %v", err)
	}
}

func TestCLIAllowsOutputAliasOutsideSource(t *testing.T) {
	root, ledger := source(t)
	target := t.TempDir()
	alias := filepath.Join(t.TempDir(), "output-alias")
	makeSymlink(t, target, alias)
	if log, err := indexCLI(t, root, ledger, filepath.Join(alias, "new", "index.json")); err != nil {
		t.Fatalf("safe output alias rejected: %v: %s", err, log)
	}
	if _, err := os.ReadFile(filepath.Join(target, "new", "index.json")); err != nil {
		t.Fatal(err)
	}
}

func TestCLIRejectsEmptyLedgerAndInvalidSourceRoots(t *testing.T) {
	empty := sourceRecord{Format: "signal-frontier/owner-source-ledger/v1"}
	t.Run("empty-directory", func(t *testing.T) {
		out := filepath.Join(t.TempDir(), "index.json")
		if log, err := indexCLI(t, t.TempDir(), empty, out); err == nil {
			t.Fatalf("empty ledger accepted: %s", log)
		}
		if _, err := os.Lstat(out); !os.IsNotExist(err) {
			t.Fatal("empty index published")
		}
	})
	t.Run("regular-file", func(t *testing.T) {
		root := filepath.Join(t.TempDir(), "not-a-directory")
		if err := os.WriteFile(root, []byte("keep\n"), 0600); err != nil {
			t.Fatal(err)
		}
		if log, err := indexCLI(t, root, empty, filepath.Join(t.TempDir(), "index.json")); err == nil {
			t.Fatalf("regular file root accepted: %s", log)
		}
	})
	t.Run("symlink", func(t *testing.T) {
		root, _ := source(t)
		alias := filepath.Join(t.TempDir(), "source-alias")
		makeSymlink(t, root, alias)
		if log, err := indexCLI(t, alias, empty, filepath.Join(t.TempDir(), "index.json")); err == nil {
			t.Fatalf("symlink root silently skipped: %s", log)
		}
	})
	t.Run("empty-argument", func(t *testing.T) {
		if log, err := indexCLI(t, "", empty, filepath.Join(t.TempDir(), "index.json")); err == nil {
			t.Fatalf("empty source argument accepted: %s", log)
		}
	})
}

func TestBuildIndexRejectsEmptyRoot(t *testing.T) {
	if _, err := buildIndex("", sourceRecord{}); err == nil {
		t.Fatal("empty source root accepted")
	}
}
