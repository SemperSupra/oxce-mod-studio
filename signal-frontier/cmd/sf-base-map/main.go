// Command sf-base-map emits the original 10x10x1 frontier access-lift
// structural MAP. It does NOT bind a terrain or assert native basescape load.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
)

func generate() []byte {
	const size = 10
	b := make([]byte, 3+size*size*4)
	b[0], b[1], b[2] = 10, 10, 1
	for i := 0; i < 100; i++ {
		b[3+4*i] = 1
	} // original SFROOM walkable floor at MCD slot 1
	return b
}
func write(path string, b []byte) error {
	if path == "" {
		return errors.New("-out required")
	}
	if e := os.MkdirAll(filepath.Dir(path), 0755); e != nil {
		return e
	}
	f, e := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
	if e != nil {
		return fmt.Errorf("no-clobber: %w", e)
	}
	defer f.Close()
	if _, e = f.Write(b); e != nil {
		os.Remove(path)
		return e
	}
	return nil
}
func main() {
	p := flag.String("out", "", "absent MAPS/SFBASE00.MAP target")
	flag.Parse()
	if flag.NArg() != 0 {
		os.Exit(2)
	}
	b := generate()
	if e := write(*p, b); e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	d := sha256.Sum256(b)
	json.NewEncoder(os.Stdout).Encode(map[string]any{"format": "signal-frontier/original-base-map/v1", "sha256": hex.EncodeToString(d[:]), "terrainBinding": "NOT_RUN", "nativeBaseLoad": "NOT_RUN"})
}
