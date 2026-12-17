package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"strings"
	"testing"
)

func linkTestMap() []byte { m := make([]byte, 3+10*10*4); m[0], m[1], m[2] = 10, 10, 1; return m }
func linkTestRoute(count int) []byte {
	r := make([]byte, count*24)
	for i := 0; i < count; i++ {
		r[i*24], r[i*24+1], r[i*24+2] = byte(2+i%5), byte(2+i%5), 0
		for j := 0; j < 5; j++ {
			r[i*24+4+3*j] = 255
		}
	}
	return r
}
func TestRouteIndexValidConnectedAndNativeSpecials(t *testing.T) {
	r := linkTestRoute(3)
	r[4] = 1
	r[7] = 2    // node0 -> 1,2
	r[24+4] = 0 // node1 -> 0
	for slot, b := range []byte{251, 252, 253, 254, 255} {
		r[2*24+4+3*slot] = b
	}
	if err := checkMissionRouteBounds(linkTestMap(), r); err != nil {
		t.Fatal(err)
	}
}
func TestRouteIndexZeroIsValidNotUnused(t *testing.T) {
	r := linkTestRoute(1)
	r[4] = 0 // node 0 self-link is parsed as index zero, not a sentinel
	if err := checkMissionRouteBounds(linkTestMap(), r); err != nil {
		t.Fatal(err)
	}
}
func TestRouteRejectDanglingLocalIndicesAllFiveSlots(t *testing.T) {
	for slot := 0; slot < 5; slot++ {
		t.Run(string(rune('A'+slot)), func(t *testing.T) {
			r := linkTestRoute(2)
			r[24+4+3*slot] = 2 // count 2, highest valid index 1
			if err := checkMissionRouteBounds(linkTestMap(), r); err == nil || !strings.Contains(err.Error(), "absent local node 2") {
				t.Fatalf("dangling link admitted: %v", err)
			}
		})
	}
}
func TestRouteAcceptMaxLocalIndexAndPreserveAncillaryBytes(t *testing.T) {
	r := linkTestRoute(251)
	r[4] = 250
	r[5] = 255
	r[6] = 252 // other bytes do not encode local link ID
	if err := checkMissionRouteBounds(linkTestMap(), r); err != nil {
		t.Fatal(err)
	}
}
func TestRouteRejectFirstAbsentIndexWith251Nodes(t *testing.T) {
	// 251 is OXCE's special WEST sentinel, not local index 251.
	r := linkTestRoute(251)
	r[4] = 251
	if err := checkMissionRouteBounds(linkTestMap(), r); err != nil {
		t.Fatalf("special sentinel rejected: %v", err)
	}
	// A 2-node fixture makes 250 an invalid local target.
	r = linkTestRoute(2)
	r[4] = 250
	if err := checkMissionRouteBounds(linkTestMap(), r); err == nil {
		t.Fatal("out-of-range index 250 admitted")
	}
}
func TestRouteRejectMalformedOrEmpty(t *testing.T) {
	for _, r := range [][]byte{nil, {}, make([]byte, 23), make([]byte, 25)} {
		if err := checkMissionRouteLinks(r); err == nil {
			t.Fatal("malformed RMP admitted")
		}
	}
}
func TestRoutePositionRejectionStillPrecedesLinkRejection(t *testing.T) {
	r := linkTestRoute(1)
	r[0] = 25
	r[4] = 200
	if err := checkMissionRouteBounds(linkTestMap(), r); err == nil || !strings.Contains(err.Error(), "outside MAP dimensions") {
		t.Fatalf("coordinate first-failure changed: %v", err)
	}
}
func TestRouteReadonlyNoMutation(t *testing.T) {
	r := linkTestRoute(2)
	r[4] = 1
	before := append([]byte(nil), r...)
	if err := checkMissionRouteBounds(linkTestMap(), r); err != nil {
		t.Fatal(err)
	}
	for i := range r {
		if r[i] != before[i] {
			t.Fatal("validator mutated source")
		}
	}
}

// Owner-only positive control; the ZIP is never added to Git or public CI.
// CI without the explicitly supplied first-party source archive skips it.
func TestRouteOriginalSourceOptional(t *testing.T) {
	filename := os.Getenv("SF_SIGNAL_FRONTIER_SOURCE_ZIP")
	if filename == "" {
		t.Skip("owner first-party source archive not mounted")
	}
	contents, err := os.ReadFile(filename)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(contents)
	if hex.EncodeToString(sum[:]) != "a84d8107f93d51fc3f1d67db8671357c3d02b31f7f289f465a975c5b0b2aa2ce" {
		t.Fatal("owner source archive SHA pin mismatch")
	}
	z, err := zip.NewReader(bytes.NewReader(contents), int64(len(contents)))
	if err != nil {
		t.Fatal(err)
	}
	member := func(path string) []byte {
		t.Helper()
		for _, f := range z.File {
			if f.Name == path {
				stream, e := f.Open()
				if e != nil {
					t.Fatal(e)
				}
				data, e := io.ReadAll(stream)
				if e != nil {
					t.Fatal(e)
				}
				if e = stream.Close(); e != nil {
					t.Fatal(e)
				}
				return data
			}
		}
		t.Fatalf("missing original source %s", path)
		return nil
	}
	const root = "data/SF_ORIGINAL/"
	mp := member(root + "MAPS/SF_ROOM10.MAP")
	route := member(root + "ROUTES/SF_ROOM10.RMP")
	if len(route) != 144 {
		t.Fatalf("unexpected original six-node room route: %d", len(route))
	}
	if err := checkMissionRouteBounds(mp, route); err != nil {
		t.Fatalf("source route fails pinned local index check: %v", err)
	}
	tampered := append([]byte(nil), route...)
	tampered[4] = 250 // index 250 would be absent in six-node original RMP
	if err := checkMissionRouteBounds(mp, tampered); err == nil {
		t.Fatal("tampered original route unexpectedly passed")
	}
	if bytes.Equal(route, tampered) {
		t.Fatal("negative control did not mutate copied bytes")
	}
}
