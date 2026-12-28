package main

// X0 probe tests. Fixtures are the censused staged files themselves:
// the PAL_BATTLESCAPE chunk of the staged PALETTES.DAT (full file
// sha256 1908eefa095283e1845625a99943da90eeacc4b3c163f633fd9348e9496e4c5c,
// chunk sha256 bbfd32dcab9c60d547adb1647b971db7796edb070f716a4eed07f283aea327e6)
// and the staged SCANG.DAT (sha256 374708fff7719dd5979ec875d56cd2286f6d3cf7ec317a3b25632aab28ec37bb).
// Refreshing a fixture without updating the pins in xeno_probes.go fails
// these tests loudly -- that is the drift alarm working, not a nuisance.

import (
 "encoding/base64"
 "os"
 "path/filepath"
 "testing"
)

var stagedBattlescapeChunkB64 = "" +
 "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPjw1OjgxNjQuMjAqLSwnKSgjJSQgISAc" +
 "HRwZGRgVFRQSERAODAwLCAgHBAQEAAAADDc+CzM6CjA2CiwyCSgtCCUpByElBh0hBhodBRYZBBIVAw8RAgsMAgcIAQQEAAAA" +
 "PiwROikQNiYPMiMOLSAMKR0LJRoKIRcJHRUIGRIHFQ8GEQwFDAkDCAYCBAMBAAAAHys5HSg1GyUxGSIuFyAqFR0mExoiERce" +
 "DhQbDBEXCg4TCAsPBgkLBAYIAgMEAAAAPhQWOhMVNhETMhASLQ8QKQ0PJQwNIQsMHQkKGQgJFQcHEQUGDAQECAMDBAEBAAAA" +
 "Kx48KBw4JRo0IhgwIBYsHRQoGhIkFxAgFA4cEQwYDgoUCwgQCQYMBgQIAwIEAAAANSYYMSMWLiEVKh4TJxwSIxkQIBcOHBQN" +
 "GRILFQ8KEg0IDgoGCwgFBwUDBAMCAAAAMyoeMCccLCQaKSIYJR8WIhwUHxkSGxYQGBQOFBEMEQ4KDgsICggGBwYEAwMCAAAA" +
 "ISsYHygWHSUVGiITGCASFh0QFBoOEhcNDxQLDREKCw4ICQsGBwkFBAYDAgMCAAAAEy8lEiwjECkgDyYeDiIbDR8ZCxwWChkU" +
 "CRYRCBMPBhAMBQ0KBAkHAwYFAQMCAAAAERccEBUaDxQYDhIWDBEVCw8TCg4RCQwPCAsNBwkLBggJBQYHAwUGAgMEAQICAAAA" +
 "NDUzMTEwLS4sKiopJiclIyMiHyAfHBwbGBkYFRUUERIRDg4OCgsKBwcHAwQDAAAAHSMrGyEoGR4lFxwiFRogExcdERUaDxMX" +
 "DhAUDA4RCgwOCAkLBgcJBAUGAgIDAAAAFSEzFB8wEh0sERopDxglDhYiDRQfCxIbCg8YCA0UBwsRBgkOBAcKAwQHAQIDAAAA" +
 "Nzg3MzQzMDEwLC0sKCkoJSUlISIhHR4dGhoaFhYWEhMSDw8PCwsLBwcHBAQEAAAA"

var stagedSCANGB64 = "AAAAAAAAAAAAAAAAAAAAAA=="

func stagedBattlescapeChunk(t *testing.T) []byte {
 t.Helper()
 chunk, err := base64.StdEncoding.DecodeString(stagedBattlescapeChunkB64)
 if err != nil {
  t.Fatalf("decode staged PAL_BATTLESCAPE fixture: %v", err)
 }
 if len(chunk) != 768 {
  t.Fatalf("staged PAL_BATTLESCAPE fixture: expected 768 bytes, got %d", len(chunk))
 }
 return chunk
}

func stagedSCANG(t *testing.T) []byte {
 t.Helper()
 scang, err := base64.StdEncoding.DecodeString(stagedSCANGB64)
 if err != nil {
  t.Fatalf("decode staged SCANG fixture: %v", err)
 }
 return scang
}

func TestXenoVioletProbePinsGroup(t *testing.T) {
 result, err := probeBattlescapeViolet(stagedBattlescapeChunk(t))
 if err != nil {
  t.Fatalf("probe staged PAL_BATTLESCAPE: %v", err)
 }
 if result.Group != xenoVioletGroup {
  t.Fatalf("probe selected group 0x%X, pin is 0x%X -- palette drift or probe regression", result.Group, xenoVioletGroup)
 }
 if result.Group != 0x6 {
  t.Fatalf("pin moved without a design update: group is 0x%X", result.Group)
 }
 if result.Representative != xenoVioletRepresentative || result.RepresentativeShade != 3 {
  t.Fatalf("representative drift: got rgb(%d,%d,%d) shade %d, pin rgb(%d,%d,%d) shade 3",
   result.Representative[0], result.Representative[1], result.Representative[2], result.RepresentativeShade,
   xenoVioletRepresentative[0], xenoVioletRepresentative[1], xenoVioletRepresentative[2])
 }
 if result.MidTone != xenoVioletMidTone {
  t.Fatalf("mid-tone drift: got rgb(%d,%d,%d), pin rgb(%d,%d,%d)",
   result.MidTone[0], result.MidTone[1], result.MidTone[2], xenoVioletMidTone[0], xenoVioletMidTone[1], xenoVioletMidTone[2])
 }
}

func TestXenoVioletHueAndTolerance(t *testing.T) {
 chunk := stagedBattlescapeChunk(t)
 if !violetDominant(xenoVioletRepresentative) {
  t.Fatalf("pinned representative rgb(%d,%d,%d) is not violet-dominant (blue >= red > green)",
   xenoVioletRepresentative[0], xenoVioletRepresentative[1], xenoVioletRepresentative[2])
 }
 if !violetDominant(xenoVioletMidTone) {
  t.Fatalf("pinned mid-tone rgb(%d,%d,%d) is not violet-dominant", xenoVioletMidTone[0], xenoVioletMidTone[1], xenoVioletMidTone[2])
 }
 if d := rgbDistance(xenoVioletRepresentative, xenoVioletTarget); d > xenoVioletTolerance {
  t.Fatalf("pinned representative is %.2f from target #9567ba, tolerance %.0f", d, xenoVioletTolerance)
 }
 // The design nomination was group 0xE. The probe overruled it on the
 // staged bytes: 0xE's mid-tone is not violet-dominant and its ramp
 // never comes within tolerance of the target. Keep the evidence here
 // so the nomination is not quietly re-adopted later.
 if mid := battlescapeColor(chunk, 0xE, 8); violetDominant(mid) {
  t.Fatalf("group 0xE mid-tone became violet-dominant rgb(%d,%d,%d); revisit the pin", mid[0], mid[1], mid[2])
 }
 bestE := rgbDistance(battlescapeColor(chunk, 0xE, 0), xenoVioletTarget)
 for shade := 1; shade < 16; shade++ {
  if d := rgbDistance(battlescapeColor(chunk, 0xE, shade), xenoVioletTarget); d < bestE {
   bestE = d
  }
 }
 if bestE <= xenoVioletTolerance {
  t.Fatalf("group 0xE ramp now approaches target within tolerance (%.2f); revisit the pin", bestE)
 }
 if xenoVioletGroup == 0xF {
  t.Fatal("group 0xF is engine-overwritten with a grey gradient at load; it must never be the pin")
 }
}

func TestBattlescapeChunkExtraction(t *testing.T) {
 full := make([]byte, paletteChunkCount*paletteChunkStride)
 for i := range full {
  full[i] = byte(i / paletteChunkStride) // chunk id in every byte
 }
 chunk, err := battlescapeChunk(full)
 if err != nil {
  t.Fatalf("extract chunk: %v", err)
 }
 if len(chunk) != 768 || chunk[0] != battlescapeChunkID || chunk[767] != battlescapeChunkID {
  t.Fatalf("extracted the wrong chunk: len %d, first %d, last %d", len(chunk), chunk[0], chunk[767])
 }
 if _, err := battlescapeChunk(full[:len(full)-1]); err == nil {
  t.Fatal("accepted a truncated PALETTES.DAT")
 }
 if _, err := probeBattlescapeViolet(chunk[:767]); err == nil {
  t.Fatal("accepted a truncated PAL_BATTLESCAPE chunk")
 }
}

func TestXenoScanGCensus(t *testing.T) {
 scang := stagedSCANG(t)
 frames, err := censusSCANGFrames(scang)
 if err != nil {
  t.Fatalf("census staged SCANG: %v", err)
 }
 if frames != xenoScanGCensusFrames {
  t.Fatalf("staged SCANG census is %d frames, pin is %d -- the staged file changed; revisit the X0 pins", frames, xenoScanGCensusFrames)
 }
 for i, b := range scang {
  if b != 0 {
   t.Fatalf("staged SCANG byte %d is %d; the censused stub frame is blank", i, b)
  }
 }
 // The pinned indices are authoring targets for slice X1. Against the
 // censused file NONE of them is backed by a frame yet; the file must
 // grow to xenoScanGRequiredFrames frames before any SFXENO record may
 // carry a nonzero ScanG. If this ever flips, X1 has landed the SCANG
 // extension and the census pin above must be updated in the same PR.
 for _, index := range []int{xenoScanGPool, xenoScanGStructure, xenoScanGInterest} {
  if scanGFrameBacked(index, frames) {
   t.Fatalf("ScanG index %d unexpectedly backed by %d frames", index, frames)
  }
  if !scanGFrameBacked(index, xenoScanGRequiredFrames) {
   t.Fatalf("ScanG index %d would not be backed even at the required %d frames", index, xenoScanGRequiredFrames)
  }
 }
 if xenoScanGRequiredFrames != 69 {
  t.Fatalf("required-frames pin moved: %d", xenoScanGRequiredFrames)
 }
 if _, err := censusSCANGFrames(make([]byte, scanGFrameBytes+1)); err == nil {
  t.Fatal("accepted a SCANG.DAT with a trailing partial frame")
 }
}

func TestXenoScanGByteEncoding(t *testing.T) {
 // The MCD ScanG field is a little-endian uint16 at record offset 20;
 // every other byte of the record must stay untouched.
 record := make([]byte, 62)
 writeScanG(record, xenoScanGStructure)
 if record[20] != byte(xenoScanGStructure) || record[21] != 0 {
  t.Fatalf("ScanG bytes at offset 20: got %d,%d", record[20], record[21])
 }
 for i, b := range record {
  if i != 20 && b != 0 {
   t.Fatalf("writeScanG touched byte %d", i)
  }
 }
 if got := readScanG(record); got != xenoScanGStructure {
  t.Fatalf("readScanG round-trip: got %d", got)
 }
 writeScanG(record, 0x123)
 if record[20] != 0x23 || record[21] != 0x01 {
  t.Fatalf("ScanG is not little-endian: bytes %d,%d", record[20], record[21])
 }
}

func runProbeCLIWithFiles(t *testing.T, chunk, scang []byte) error {
 t.Helper()
 dir := t.TempDir()
 palettes := make([]byte, paletteChunkCount*paletteChunkStride)
 copy(palettes[battlescapeChunkID*paletteChunkStride:], chunk)
 palettesPath := filepath.Join(dir, "PALETTES.DAT")
 scangPath := filepath.Join(dir, "SCANG.DAT")
 if err := os.WriteFile(palettesPath, palettes, 0600); err != nil {
  t.Fatal(err)
 }
 if err := os.WriteFile(scangPath, scang, 0600); err != nil {
  t.Fatal(err)
 }
 return runXenoProbeCLI([]string{palettesPath, scangPath})
}

func TestXenoProbeCLIEnforcesPinnedPaletteAndBlankSCANG(t *testing.T) {
 t.Run("accepts exact staged probe inputs", func(t *testing.T) {
  if err := runProbeCLIWithFiles(t, stagedBattlescapeChunk(t), stagedSCANG(t)); err != nil {
   t.Fatalf("exact staged inputs rejected: %v", err)
  }
 })

 t.Run("rejects representative shade drift", func(t *testing.T) {
  chunk := append([]byte(nil), stagedBattlescapeChunk(t)...)
  at := (xenoVioletGroup*16 + 3) * 3
  if chunk[at] != 34 {
   t.Fatalf("representative red input changed: got %d, want 34", chunk[at])
  }
  chunk[at]++ // 34 -> 35 changes display RGB red 136 -> 140.
  if err := runProbeCLIWithFiles(t, chunk, stagedSCANG(t)); err == nil {
   t.Fatal("CLI accepted a changed representative within the broad tolerance")
  }
 })

 t.Run("rejects mid-tone drift", func(t *testing.T) {
  chunk := append([]byte(nil), stagedBattlescapeChunk(t)...)
  at := (xenoVioletGroup*16 + 8) * 3
  chunk[at]++
  if err := runProbeCLIWithFiles(t, chunk, stagedSCANG(t)); err == nil {
   t.Fatal("CLI accepted a changed pinned mid-tone")
  }
 })

 t.Run("rejects nonblank one-frame SCANG", func(t *testing.T) {
  scang := stagedSCANG(t)
  scang[0] = 1
  if err := runProbeCLIWithFiles(t, stagedBattlescapeChunk(t), scang); err == nil {
   t.Fatal("CLI accepted nonblank SCANG while frame count stayed at one")
  }
 })
}
