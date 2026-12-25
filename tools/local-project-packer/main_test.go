package main

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func runCLI(args ...string) (int, string, string) {
	var stdout, stderr bytes.Buffer
	code := run("packer", args, &stdout, &stderr)
	return code, stdout.String(), stderr.String()
}

func TestCLIProgressiveHelp(t *testing.T) {
	code, out, errOut := runCLI()
	if code != 0 || errOut != "" {
		t.Fatalf("no-argument help failed: code=%d stderr=%q", code, errOut)
	}
	for _, want := range []string{"pack <source-folder>", "verify <archive.zip>", "unpack <archive.zip>", "does not upload files"} {
		if !strings.Contains(out, want) {
			t.Errorf("quickstart help missing %q", want)
		}
	}

	code, out, errOut = runCLI("help", "pack")
	if code != 0 || errOut != "" || !strings.Contains(out, "outside the source folder") || !strings.Contains(out, "packer verify") {
		t.Fatalf("pack help was not actionable: code=%d stdout=%q stderr=%q", code, out, errOut)
	}

	code, out, errOut = runCLI("--help", "limits")
	if code != 0 || errOut != "" || !strings.Contains(out, "16 GiB") || !strings.Contains(out, "symbolic links") {
		t.Fatalf("limits help missing guardrails: code=%d stdout=%q stderr=%q", code, out, errOut)
	}
}

func TestCLIInvalidInputShowsRelevantHelp(t *testing.T) {
	code, out, errOut := runCLI("pack")
	if code != 2 || out != "" || !strings.Contains(errOut, "pack needs a source folder") ||
		!strings.Contains(errOut, "Usage: packer pack <source-folder> <new-archive.zip>") {
		t.Fatalf("pack arity error was not actionable: code=%d stdout=%q stderr=%q", code, out, errOut)
	}

	code, out, errOut = runCLI("compress", "source")
	if code != 2 || out != "" || !strings.Contains(errOut, `unknown command "compress"`) || !strings.Contains(errOut, "packer help") {
		t.Fatalf("unknown command did not lead to help: code=%d stdout=%q stderr=%q", code, out, errOut)
	}
}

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
