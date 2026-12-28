package main

// Xenoflora slice X0: two measurement probes that convert the SFXENO
// design's nominations into pins before any sprite depends on them.
// No art, no MCD/PCK output, no ruleset change: pins and tests only.
//
// Palette probe: the staged PALETTES.DAT is Signal Frontier's own authored
// palette (cmd/sf-media resourcePalette), not the stock retail palette, so
// the design's nomination of group 0xE -- the stock palette's violet range
// -- had to be measured, not trusted. The probe selects, among the groups
// whose mid-tone is violet-dominant, the group whose ramp passes closest
// to the Geoscape identity colour of Cairn texture 3, #9567ba. Group 0xF
// is never a candidate: the engine overwrites PAL_BATTLESCAPE's last 16
// entries with a hardcoded grey gradient at load.
//
// SCANG probe: SCANG.DAT is loaded by the engine as a SurfaceSet of 4x4
// frames (16 bytes per frame) and MiniMapView draws frame ScanG+35 for a
// nonzero ScanG. SF ships no retail SCANG.DAT; its staged file is SF's own
// authored stub. The census below pins what that file actually holds.

import (
 "encoding/binary"
 "errors"
 "fmt"
 "math"
 "os"
)

// PALETTES.DAT layout (engine Palette::palOffset): five chunks of
// 768 RGB6 bytes plus six separator bytes; chunk 4 is PAL_BATTLESCAPE.
// Stored values are 6-bit; the engine scales them by 4 for display.
const (
 paletteChunkStride = 768 + 6
 paletteChunkCount  = 5
 battlescapeChunkID = 4
 paletteDisplayScale = 4
)

// xenoVioletTarget is the Geoscape identity colour of Cairn texture 3
// (planet generator TEXTURE.DAT group 6), as 8-bit RGB.
var xenoVioletTarget = [3]byte{0x95, 0x67, 0xba}

// xenoVioletGroup is the pinned PAL_BATTLESCAPE group for the xenoflora
// family, as measured by probeBattlescapeViolet on the staged palette:
// group 0x6, the authored "anomalous violet" ramp. The design nomination
// was 0xE; the probe overruled it (0xE's mid-tone is blue-dominant, not
// violet-dominant, and its ramp never comes within tolerance of target).
const xenoVioletGroup = 0x6

// Pinned representative colours of xenoVioletGroup in chunk 4, 8-bit RGB:
// the closest-approach shade and the mid-tone. If the staged palette
// drifts, the probe test fails against these pins instead of silently
// re-skinning the biome.
var (
 xenoVioletRepresentative = [3]byte{136, 96, 192} // shade 3
 xenoVioletMidTone        = [3]byte{80, 56, 112}  // shade 8
)

// xenoVioletTolerance is the maximum Euclidean distance (8-bit RGB space)
// between the pinned group's closest-approach colour and xenoVioletTarget.
// Measured distance is ~15.9; the nearest rival group (0xD) approaches no
// closer than ~51, so 32 separates the winner from the field with margin.
const xenoVioletTolerance = 32.0

// battlescapeChunk extracts chunk 4 (PAL_BATTLESCAPE) from a staged
// PALETTES.DAT image, failing closed on any size mismatch.
func battlescapeChunk(palettes []byte) ([]byte, error) {
 if len(palettes) != paletteChunkCount*paletteChunkStride {
  return nil, fmt.Errorf("PALETTES.DAT: expected %d bytes (%d chunks), got %d", paletteChunkCount*paletteChunkStride, paletteChunkCount, len(palettes))
 }
 start := battlescapeChunkID * paletteChunkStride
 return palettes[start : start+768], nil
}

// battlescapeColor returns the display colour (RGB6 x4) of one entry of a
// PAL_BATTLESCAPE chunk: group 0..15, shade 0..15.
func battlescapeColor(chunk []byte, group, shade int) [3]byte {
 o := (group*16 + shade) * 3
 return [3]byte{chunk[o] * paletteDisplayScale, chunk[o+1] * paletteDisplayScale, chunk[o+2] * paletteDisplayScale}
}

// violetDominant is the design's hue test: blue >= red > green.
func violetDominant(c [3]byte) bool { return c[2] >= c[0] && c[0] > c[1] }

func rgbDistance(a, b [3]byte) float64 {
 dr := float64(a[0]) - float64(b[0])
 dg := float64(a[1]) - float64(b[1])
 db := float64(a[2]) - float64(b[2])
 return math.Sqrt(dr*dr + dg*dg + db*db)
}

type violetProbeResult struct {
 Group               int
 Representative      [3]byte // closest-approach colour to the target
 RepresentativeShade int
 MidTone             [3]byte // shade 8 colour
 BestDistance        float64
}

// probeBattlescapeViolet measures a PAL_BATTLESCAPE chunk and selects the
// xenoflora violet group: candidates are groups 1..14 (group 0 is the
// zeroed sentinel group; group 0xF is engine-overwritten) whose mid-tone
// is violet-dominant; the winner's ramp passes closest to the target.
func probeBattlescapeViolet(chunk []byte) (violetProbeResult, error) {
 if len(chunk) != 768 {
  return violetProbeResult{}, fmt.Errorf("PAL_BATTLESCAPE chunk: expected 768 bytes, got %d", len(chunk))
 }
 var best violetProbeResult
 found := false
 for group := 1; group <= 14; group++ {
  mid := battlescapeColor(chunk, group, 8)
  if !violetDominant(mid) {
   continue
  }
  rep := battlescapeColor(chunk, group, 0)
  repShade, repDist := 0, rgbDistance(rep, xenoVioletTarget)
  for shade := 1; shade < 16; shade++ {
   c := battlescapeColor(chunk, group, shade)
   if d := rgbDistance(c, xenoVioletTarget); d < repDist {
    rep, repShade, repDist = c, shade, d
   }
  }
  if !found || repDist < best.BestDistance {
   best = violetProbeResult{Group: group, Representative: rep, RepresentativeShade: repShade, MidTone: mid, BestDistance: repDist}
   found = true
  }
 }
 if !found {
  return violetProbeResult{}, errors.New("no violet-dominant group in PAL_BATTLESCAPE chunk")
 }
 return best, nil
}

// SCANG.DAT facts (engine source): Mod::loadVanillaResources builds a
// SurfaceSet(4, 4) from GEODATA/SCANG.DAT, so one frame is 16 bytes;
// MiniMapView draws frame ScanG+35 for any nonzero ScanG index and skips
// the tile part when that frame does not exist.
const (
 scanGFrameBytes = 16
 scanGIndexBase  = 35
)

// Design-nominated ScanG indices for SFXENO (pools / flora structure /
// points of interest), pinned here as authoring targets for slice X1.
const (
 xenoScanGPool      = 20
 xenoScanGStructure = 26
 xenoScanGInterest  = 33
)

// xenoScanGRequiredFrames is the frame count a SCANG.DAT must reach
// before the largest pinned index resolves to a real frame.
const xenoScanGRequiredFrames = xenoScanGInterest + scanGIndexBase + 1 // 69

// xenoScanGCensusFrames pins the census of the staged SCANG.DAT: SF's own
// authored stub holds exactly one (blank) frame, so NO nonzero ScanG index
// is backed by a frame today. Extending SCANG.DAT to xenoScanGRequiredFrames
// frames is slice X1 work (the stub is generated in cmd/sf-media); if the
// staged file changes, the census test fails and this pin must be revisited.
const xenoScanGCensusFrames = 1

// censusSCANGFrames counts the 4x4 frames in a SCANG.DAT image, failing
// closed on a trailing partial frame.
func censusSCANGFrames(scang []byte) (int, error) {
 if len(scang)%scanGFrameBytes != 0 {
  return 0, fmt.Errorf("SCANG.DAT: %d bytes is not a whole number of %d-byte frames", len(scang), scanGFrameBytes)
 }
 return len(scang) / scanGFrameBytes, nil
}

// scanGFrameBacked reports whether a nonzero ScanG index resolves to an
// existing frame in a file holding the given number of frames.
func scanGFrameBacked(index, frames int) bool {
 return index > 0 && index+scanGIndexBase < frames
}

// writeScanG / readScanG pin the MCD encoding of the ScanG field: a
// little-endian uint16 at record offset 20 (engine MapDataSet byte-swaps
// with SDL_SwapLE16 on load). Slice X1's writer emits through writeScanG.
func writeScanG(record []byte, index int) { binary.LittleEndian.PutUint16(record[20:22], uint16(index)) }
func readScanG(record []byte) int         { return int(binary.LittleEndian.Uint16(record[20:22])) }

// runXenoProbeCLI measures real staged files and fails closed if the
// representative color/ramp or blank SCANG stub disagrees with the pins above.
func runXenoProbeCLI(args []string) error {
 if len(args) != 2 || args[0] == "" || args[1] == "" {
  return errors.New("usage: room-fixture probe-xeno <PALETTES.DAT> <SCANG.DAT>")
 }
 palettes, err := os.ReadFile(args[0])
 if err != nil {
  return fmt.Errorf("read PALETTES.DAT: %w", err)
 }
 chunk, err := battlescapeChunk(palettes)
 if err != nil {
  return err
 }
 result, err := probeBattlescapeViolet(chunk)
 if err != nil {
  return err
 }
 fmt.Printf("xeno-violet-group: 0x%X (pin 0x%X)\n", result.Group, xenoVioletGroup)
 fmt.Printf("xeno-violet-representative: rgb(%d,%d,%d) shade %d distance %.2f (tolerance %.0f)\n",
  result.Representative[0], result.Representative[1], result.Representative[2], result.RepresentativeShade, result.BestDistance, xenoVioletTolerance)
 fmt.Printf("xeno-violet-midtone: rgb(%d,%d,%d) violet-dominant %v\n",
  result.MidTone[0], result.MidTone[1], result.MidTone[2], violetDominant(result.MidTone))
 if result.Group != xenoVioletGroup {
  return fmt.Errorf("measured violet group 0x%X disagrees with pin 0x%X", result.Group, xenoVioletGroup)
 }
 if result.RepresentativeShade != 3 || result.Representative != xenoVioletRepresentative {
  return fmt.Errorf("measured violet representative rgb(%d,%d,%d) shade %d disagrees with pin rgb(%d,%d,%d) shade 3",
   result.Representative[0], result.Representative[1], result.Representative[2], result.RepresentativeShade,
   xenoVioletRepresentative[0], xenoVioletRepresentative[1], xenoVioletRepresentative[2])
 }
 if result.MidTone != xenoVioletMidTone {
  return fmt.Errorf("measured violet mid-tone rgb(%d,%d,%d) disagrees with pin rgb(%d,%d,%d)",
   result.MidTone[0], result.MidTone[1], result.MidTone[2],
   xenoVioletMidTone[0], xenoVioletMidTone[1], xenoVioletMidTone[2])
 }
 if result.BestDistance > xenoVioletTolerance {
  return fmt.Errorf("measured violet distance %.2f exceeds tolerance %.0f", result.BestDistance, xenoVioletTolerance)
 }
 scang, err := os.ReadFile(args[1])
 if err != nil {
  return fmt.Errorf("read SCANG.DAT: %w", err)
 }
 frames, err := censusSCANGFrames(scang)
 if err != nil {
  return err
 }
 fmt.Printf("scang-frames: %d (census pin %d); required for pinned indices: %d\n", frames, xenoScanGCensusFrames, xenoScanGRequiredFrames)
 fmt.Printf("scang-pinned-indices: pool %d, structure %d, interest %d; backed by censused file: %v\n",
  xenoScanGPool, xenoScanGStructure, xenoScanGInterest, scanGFrameBacked(xenoScanGInterest, frames))
 if frames != xenoScanGCensusFrames {
  return fmt.Errorf("measured SCANG census %d frames disagrees with pin %d", frames, xenoScanGCensusFrames)
 }
 for i, value := range scang {
  if value != 0 {
   return fmt.Errorf("measured SCANG stub is not blank: byte %d is %d", i, value)
  }
 }
 return nil
}
