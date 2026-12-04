// Original first-party two-second procedural tone, bounded continuity experiment.
package main
import("encoding/binary";"math";"os";"path/filepath")
func legacyWave(hz float64) []byte {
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
	for i := 0; i < count; i++ {
		t := float64(i) / sampleRate
		env := math.Min(1, t*9) * math.Min(1, (2-t)*9)
		pulse := []float64{1, 1.25, 1.125, 1.5}[(i*4)/sampleRate%4]
		n := int16(math.Round(6000 * env * (0.7*math.Sin(2*math.Pi*hz*pulse*t) + 0.3*math.Sin(math.Pi*hz*t))))
		binary.LittleEndian.PutUint16(b[44+i*2:], uint16(n))
	}
	return b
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
	// Integrate phase rather than multiply absolute time by the changing
	// frequency. This preserves continuity across quarter-second transitions.
	phase := 0.0
	for i := 0; i < count; i++ {
		t := float64(i) / sampleRate
		env := math.Min(1, t*9) * math.Min(1, (2-t)*9)
		pulse := []float64{1, 1.25, 1.125, 1.5}[(i*4)/sampleRate%4]
		n := int16(math.Round(6000 * env * (0.7*math.Sin(phase) + 0.3*math.Sin(math.Pi*hz*t))))
		binary.LittleEndian.PutUint16(b[44+i*2:], uint16(n))
		phase += 2 * math.Pi * hz * pulse / sampleRate
	}
	return b
}
func main(){
 if len(os.Args)!=2 {panic("expected output directory")}
 root:=os.Args[1]
 for n,hz:=range map[string]float64{"gmgeo1.wav":196,"gminter.wav":277,"gmtactic1.wav":147,"gmenbase.wav":220}{
  for v,b:=range map[string][]byte{"baseline":legacyWave(hz),"corrected":wave(hz)}{
   d:=filepath.Join(root,v)
   if e:=os.MkdirAll(d,0755);e!=nil{panic(e)}
   if e:=os.WriteFile(filepath.Join(d,n),b,0644);e!=nil{panic(e)}
  }
 }
}
