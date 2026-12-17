package main

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

func makeZip(files map[string][]byte) []byte {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for n, v := range files {
		w, _ := z.Create(n)
		w.Write(v)
	}
	z.Close()
	return buf.Bytes()
}
func TestBadZipRejected(t *testing.T) {
	r := audit([]byte("garbage"))
	if r.Status != "SOURCE_REJECTED" || !strings.HasPrefix(r.FirstFailure, "bad_zip") {
		t.Fatal(r)
	}
}
func TestPathEscapeReject(t *testing.T) {
	r := audit(makeZip(map[string][]byte{"../retail.bin": {1}}))
	if r.Status != "SOURCE_REJECTED" || !strings.HasPrefix(r.FirstFailure, "unexpected_or_unsafe_path") {
		t.Fatal(r)
	}
}
func TestDuplicateCaseReject(t *testing.T) {
	r := audit(makeZip(map[string][]byte{data + "MAPS/Test.MAP": {1}, data + "maps/test.map": {2}}))
	if r.Status != "SOURCE_REJECTED" || !strings.HasPrefix(r.FirstFailure, "duplicate_or_case_collision") {
		t.Fatal(r)
	}
}
func TestMissingRequiredAssetReject(t *testing.T) {
	r := audit(makeZip(map[string][]byte{mod + "metadata.yml": []byte("id: signal-frontier\n")}))
	if r.Status != "SOURCE_REJECTED" || !strings.HasPrefix(r.FirstFailure, "missing_native_resource") {
		t.Fatal(r)
	}
}
func TestNoFalseGameplay(t *testing.T) {
	r := audit(makeZip(map[string][]byte{mod + "metadata.yml": []byte("abc")}))
	if r.RealEngine != "NOT_RUN" || r.Gameplay != "NOT_RUN" {
		t.Fatal(r)
	}
}
