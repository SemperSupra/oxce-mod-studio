// Command sf-media emits original first-party indexed Signal Frontier media.
// Source-format tests are not native OXCE render or playback acceptance.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"image"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"sort"
)

type fileRecord struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
	Bytes  int    `json:"bytes"`
}
type receipt struct {
	Format      string       `json:"format"`
	Files       []fileRecord `json:"files"`
	NativeMedia string       `json:"nativeMedia"`
}

var palette = originalPNGPalette()

func draw(w, h int, kind string) []byte {
	im := image.NewPaletted(image.Rect(0, 0, w, h), palette)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := uint8(0)
			switch kind {
			case "marker":
				if x%3 == 1 || y == 1 {
					c = 2
			}
			case "ranks":
				if x%7 == 3 || y == 3 {
					c = 1
			}
				if x%7 == 2 && y == 2 {
					c = 3
			}
			case "touch":
				if x%32 == 0 || x%32 == 31 || y == 0 || y == h-1 {
					c = 2
			}
				if x%32 > 10 && x%32 < 22 && y > 7 && y < 17 {
					c = 1
			}
			case "paperdoll":
				dx, dy := x-160, y-100
				if dx*dx+dy*dy < 45*45 {
					c = 4
			}
				if dx*dx+(dy+58)*(dy+58) < 17*17 {
					c = 1
			}
				if dx > -4 && dx < 4 && dy < 20 && dy > -20 {
					c = 2
			}
			case "relay":
				dx, dy := x-w/2, y-h/2
				if dx*dx+dy*dy < (w/2-2)*(w/2-2) && (dx*dx+dy*dy) > (w/3)*(w/3) {
					c = 2
			}
				if dx == 0 || dy == 0 {
					c = 3
			}
		}
			im.SetColorIndex(x, y, artPixelIndex(c))
		}
	}
	var b bytes.Buffer
	if err := png.Encode(&b, im); err != nil {
		panic(err)
	}
	return b.Bytes()
}
func wave(hz float64) []byte {
	const sampleRate = 22050
	const count = sampleRate * 2
	b := make([]byte, 44+count*2)
	copy(b, "RIFF")
	binary.LittleEndian.PutUint32(b[4:], uint32(len(b)-8))
	copy(b[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(b[16:], 16)
	binary.LittleEndian.PutUint16(b[20:], 1)
	binary.LittleEndian.PutUint16(b[22:], 1)
	binary.LittleEndian.PutUint32(b[24:], sampleRate)
	binary.LittleEndian.PutUint32(b[28:], sampleRate*2)
	binary.LittleEndian.PutUint16(b[32:], 2)
	binary.LittleEndian.PutUint16(b[34:], 16)
	copy(b[36:], "data")
	binary.LittleEndian.PutUint32(b[40:], count*2)
	// Integrate frequency into phase; multiplying the current frequency by
	// elapsed time jumps the waveform at each quarter-second note change.
	// Keep the existing motif, PCM profile, level and duration.
	phase := 0.0
	for i := 0; i < count; i++ {
		t := float64(i) / sampleRate
		tail := float64(count-1-i) / sampleRate
		env := math.Min(1, t*9) * math.Min(1, tail*9)
		pulse := []float64{1, 1.25, 1.125, 1.5}[(i*4)/sampleRate%4]
		n := int16(math.Round(6000 * env * (0.7*math.Sin(phase) + 0.3*math.Sin(math.Pi*hz*t))))
		binary.LittleEndian.PutUint16(b[44+i*2:], uint16(n))
		phase = math.Mod(phase+2*math.Pi*hz*pulse/sampleRate, 2*math.Pi)
	}
	return b
}
func outputs() map[string][]byte {
	out := map[string][]byte{
		"multiplayer/sf-globe-markers.png":    globeMarkersPNG(),
		"multiplayer/sf-expedition-ended.png": quietPanelPNG(),
		"multiplayer/sf-equipment-panel.png":  equipmentPanelPNG(),
		"multiplayer/sf-transfer-panel.png":   transferPanelPNG(),
		"multiplayer/sf-kneel-button.png":     stancePNG(),
		"multiplayer/sf-tiny-ranks.png":       tinyRanksPNG(),
		"multiplayer/sf-touch-controls.png":   touchControlsPNG(),
		"multiplayer/sf-survey-paperdoll.png": draw(320, 200, "paperdoll"),
		"multiplayer/sf-relay-indicator.png":  draw(32, 32, "relay"),
								}
	for p, b := range originalScoreTracks() {
		out[p] = b
	}
	for p, b := range supplemental() {
		out[p] = b
	}
	for p, b := range soundCatalogs() {
		out[p] = b
	}
	return out
}
func writeAll(root string, content map[string][]byte) (receipt, error) {
	r := receipt{Format: "signal-frontier/original-indexed-media/v1", NativeMedia: "NOT_RUN"}
	if root == "" {
		return r, errors.New("-out is required")
	}
	if _, err := os.Stat(root); err == nil {
		return r, errors.New("refusing existing output root")
	} else if !errors.Is(err, os.ErrNotExist) {
		return r, err
	}
	if err := os.MkdirAll(root, 0755); err != nil {
		return r, err
	}
	paths := make([]string, 0, len(content))
	for p := range content {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	for _, p := range paths {
		target := filepath.Join(root, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			return r, err
		}
		if err := os.WriteFile(target, content[p], 0644); err != nil {
			return r, err
		}
		digest := sha256.Sum256(content[p])
		r.Files = append(r.Files, fileRecord{p, hex.EncodeToString(digest[:]), len(content[p])})
	}
	return r, nil
}
func main() {
	root := flag.String("out", "", "destination absent directory")
	flag.Parse()
	if flag.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "unexpected arguments")
		os.Exit(2)
	}
	r, e := writeAll(*root, outputs())
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	json.NewEncoder(os.Stdout).Encode(r)
}
