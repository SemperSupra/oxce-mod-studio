package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"math"
	"testing"
)

func TestOriginalScoreArrangements(t *testing.T) {
	tracks:=originalScoreTracks()
	seen:=map[[32]byte]bool{}
	if len(tracks)!=4 { t.Fatal("missing score") }
	for _,p:=range scoreProfiles {
		t.Run(p.name,func(t *testing.T){
			w:=tracks["SOUND/"+p.name+".wav"]
			n:=p.seconds*scoreRate
			if len(w)!=44+2*n || binary.LittleEndian.Uint32(w[4:])!=uint32(len(w)-8) ||
				binary.LittleEndian.Uint32(w[40:])!=uint32(2*n) ||
				binary.LittleEndian.Uint16(w[22:])!=1 ||
				binary.LittleEndian.Uint32(w[24:])!=scoreRate ||
				binary.LittleEndian.Uint16(w[34:])!=16 {
				t.Fatal("invalid source WAV contract")
			}
			if !bytes.Equal(w,renderScore(p)) { t.Fatal("nondeterministic arrangement") }
			h:=sha256.Sum256(w)
			if seen[h] { t.Fatal("duplicate score") };seen[h]=true
			at:=func(i int) int { return int(int16(binary.LittleEndian.Uint16(w[44+2*i:]))) }
			if at(0)!=0 || at(n-1)!=0 { t.Fatal("loop endpoint discontinuity") }
			var energy float64
			peak,maxStep:=0,0
			bars:=map[[32]byte]bool{}
			for i:=0;i<8;i++ { bars[sha256.Sum256(w[44+2*i*n/8:44+2*(i+1)*n/8])]=true }
			if len(bars)<6 { t.Fatal("insufficient arrangement variation") }
			for i:=0;i<n;i++{
				v:=at(i)
				energy+=float64(v*v)
				peak=max(peak,int(math.Abs(float64(v))))
				if i>0 { maxStep=max(maxStep,int(math.Abs(float64(v-at(i-1))))) }
			}
			rms:=math.Sqrt(energy/float64(n))
			if peak<2000 || peak>16383 || rms<500 || rms>7000 || maxStep>3000 {
				t.Fatalf("signal guard peak=%d rms=%.1f step=%d",peak,rms,maxStep)
			}
			t.Logf("duration=%ds distinctBars=%d peak=%d rms=%.1f maxStep=%d",p.seconds,len(bars),peak,rms,maxStep)
		})
	}
	tracks["SOUND/gmgeo1.wav"][0]=0
	if originalScoreTracks()["SOUND/gmgeo1.wav"][0]!='R' { t.Fatal("caller mutated cached score") }
}
