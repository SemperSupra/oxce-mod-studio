package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestOriginalMediaDeterministicAndReadable(t *testing.T) {
	a, b := outputs(), outputs()
	if len(a) != 78 || len(a) != len(b) {
		t.Fatal("asset count")
	}
	for p, content := range a {
		if !bytes.Equal(content, b[p]) {
			t.Fatal("nondeterministic", p)
		}
		if filepath.Ext(p) == ".png" {
			img, e := png.Decode(bytes.NewReader(content))
			if e != nil {
				t.Fatal(p, e)
			}
			if _, ok := img.(*image.Paletted); !ok {
				t.Fatal("not indexed", p)
			}
			opaque := 0
			var im image.Image = img
			for y := im.Bounds().Min.Y; y < im.Bounds().Max.Y; y++ {
				for x := im.Bounds().Min.X; x < im.Bounds().Max.X; x++ {
					_, _, _, alpha := im.At(x, y).RGBA()
					if alpha > 0 {
						opaque++
					}
				}
			}
			if opaque < 10 {
				t.Fatal("blank image", p)
			}
		} else if filepath.Ext(p) == ".wav" {
			if string(content[:4]) != "RIFF" || string(content[8:12]) != "WAVE" || binary.LittleEndian.Uint32(content[24:]) != 22050 {
				t.Fatal("not PCM WAV", p)
			}
			seconds, ok := map[string]int{"SOUND/gmgeo1.wav": 32, "SOUND/gminter.wav": 24, "SOUND/gmtactic1.wav": 32, "SOUND/gmenbase.wav": 32}[p]
			if !ok || len(content) != 44+22050*seconds*2 {
				t.Fatal("wrong WAV length", p)
			}
		}
	}
}
func TestNoClobberOutputAndHashReceipt(t *testing.T) {
	p := filepath.Join(t.TempDir(), "out")
	r, e := writeAll(p, outputs())
	if e != nil {
		t.Fatal(e)
	}
	if r.NativeMedia != "NOT_RUN" || len(r.Files) != 78 {
		t.Fatal("false qualification or count")
	}
	if _, e := writeAll(p, outputs()); e == nil {
		t.Fatal("overwrite accepted")
	}
	for _, f := range r.Files {
		b, e := os.ReadFile(filepath.Join(p, f.Path))
		if e != nil || len(b) != f.Bytes {
			t.Fatal("missing", f.Path)
		}
	}
}

func TestSupplementalSpriteFrames(t *testing.T) {
	for _, name := range []string{"SFSURVEY", "SFPROBE", "BIGOBS", "FLOOROB", "HANDOB"} {
		all := outputs()
		pck := all["UNITS/"+name+".PCK"]
		tab := all["UNITS/"+name+".TAB"]
		if len(tab) != 512*4 || len(pck) != 512*(32*40+2) {
			t.Fatal("PCK/TAB count", name)
		}
		for i := 0; i < 512; i++ {
			off := int(binary.LittleEndian.Uint32(tab[i*4:]))
			if off != i*(32*40+2) || pck[off] != 0 || pck[off+1281] != 255 {
				t.Fatal("offset", name, i)
			}
		}
		if pck[1281] != 255 {
			t.Fatal("frame terminator", name)
		}
	}
}
