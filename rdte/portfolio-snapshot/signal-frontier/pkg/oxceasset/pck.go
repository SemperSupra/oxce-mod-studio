// Package oxceasset contains shared native-format lowering primitives. It
// preserves palette indices, frame identity and stock sequential PCK loading;
// it does not infer a game's material palette or certify native rendering.
package oxceasset

import (
	"encoding/binary"
	"fmt"
)

type PCKMode string

const (
	Dense   PCKMode = "dense"
	Compact PCKMode = "compact"
)

// EncodePCK writes 32-bit little-endian TAB offsets and a sequential PCK
// stream. Index 0 is transparent; 254/255 are control bytes, not literals.
// Dense retains legacy byte identity; Compact omits transparent suffixes
// and encodes interior zero runs. No frames are skipped or deduplicated.
// The callback may reuse its buffer after returning. Stock OXCE selects TAB
// width from the zero first offset and reads frames sequentially.
func EncodePCK(width, height, count int, mode PCKMode, render func(int) []byte) ([]byte, []byte, error) {
	if width < 1 || width > 4096 || height < 1 || height > 4096 || count < 1 || count > 65536 || render == nil {
		return nil, nil, fmt.Errorf("invalid PCK dimensions, count or source")
	}
	pixels := width * height
	if int64(pixels)*int64(count) > 128*1024*1024 {
		return nil, nil, fmt.Errorf("PCK pixel budget exceeded")
	}
	if mode != Dense && mode != Compact {
		return nil, nil, fmt.Errorf("unsupported PCK mode %q", mode)
	}
	var pck []byte
	tab := make([]byte, count*4)
	for frame := 0; frame < count; frame++ {
		p := render(frame)
		if len(p) != pixels {
			return nil, nil, fmt.Errorf("frame %d: expected %d pixels, got %d", frame, pixels, len(p))
		}
		for i, v := range p {
			if v >= 254 {
				return nil, nil, fmt.Errorf("frame %d pixel %d: reserved PCK index %d", frame, i, v)
			}
		}
		binary.LittleEndian.PutUint32(tab[frame*4:], uint32(len(pck)))
		pck = append(pck, 0) // initial transparent row count
		if mode == Dense {
			pck = append(pck, p...)
		} else {
			for i := 0; i < len(p); {
				if p[i] != 0 {
					pck = append(pck, p[i])
					i++
					continue
				}
				end := i
				for end < len(p) && p[end] == 0 {
					end++
				}
				if end == len(p) { // stock surfaces start transparent
					break
				}
				for n := end - i; n > 0; {
					if n == 1 {
						pck = append(pck, 0)
						break
					}
					run := n
					if run > 255 {
						run = 255
					}
					pck = append(pck, 254, byte(run))
					n -= run
				}
				i = end
			}
		}
		pck = append(pck, 255)
	}
	return pck, tab, nil
}
