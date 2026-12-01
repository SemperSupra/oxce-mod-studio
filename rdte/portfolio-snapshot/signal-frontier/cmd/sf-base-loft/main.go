// Command sf-base-loft creates the original 64-template Signal Frontier LOFT base.
// It is not commercial X-COM media and is not an engine collision certification.
package main

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
)

const templates = 64
const templateBytes = 32

type report struct {
	Format          string `json:"format"`
	Templates       int    `json:"templates"`
	SHA256          string `json:"sha256"`
	NativeCollision string `json:"nativeCollision"`
}

// Original 16x16 planar masks. Unused template slots remain empty, while
// slots 1..4 supply deterministic independent geometry for future equipment.
// The room assembler appends five occupied/empty terrain templates at slots
// 64..68. Its assembled output, not this base, has the master's 69 templates.
func occupied(kind, x, y int) bool {
	switch kind {
	case 1:
		return y == 0
	case 2:
		return x == 0
	case 3:
		return true
	case 4:
		return x >= 4 && x < 12 && y >= 4 && y < 12
	default:
		return false
	}
}
func generate() []byte {
	b := make([]byte, templates*templateBytes)
	for t := 0; t < templates; t++ {
		for y := 0; y < 16; y++ {
			var row uint16
			for x := 0; x < 16; x++ {
				if occupied(t, x, y) {
					row |= 1 << uint(15-x)
				}
			}
			binary.LittleEndian.PutUint16(b[t*templateBytes+y*2:], row)
		}
	}
	return b
}
func publish(target string, b []byte) error {
	if target == "" {
		return errors.New("-out is required")
	}
	if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		return err
	}
	f, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		return fmt.Errorf("refusing output overwrite: %w", err)
	}
	defer f.Close()
	if _, err = f.Write(b); err != nil {
		os.Remove(target)
		return err
	}
	return nil
}
func main() {
	out := flag.String("out", "", "output base LOFTEMPS.DAT file; must not exist")
	flag.Parse()
	if flag.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "unexpected arguments")
		os.Exit(2)
	}
	b := generate()
	if err := publish(*out, b); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	sum := sha256.Sum256(b)
	r := report{Format: "signal-frontier/original-base-loft/v1", Templates: templates, SHA256: hex.EncodeToString(sum[:]), NativeCollision: "NOT_RUN"}
	json.NewEncoder(os.Stdout).Encode(r)
}
