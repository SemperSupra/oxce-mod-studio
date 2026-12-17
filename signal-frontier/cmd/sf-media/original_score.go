package main

// Original Signal Frontier score experiment. The four arrangements are
// authored note sequences, not a resampling of the old two-second tone.
// Keep stock WAV paths, mono PCM16 and 22050 Hz. Per-note attack/release
// and a bounded master fade avoid discontinuities at note/loop boundaries.
// Source and native signal qualification are distinct from listening approval.
import (
	"encoding/binary"
	"math"
	"sync"
)

const scoreRate = 22050

type scoreProfile struct {
	name string
	seconds int
	roots [8]int
	chords [8][3]int
	melody [8][4]int // MIDI pitches; 0 means deliberate rest.
	pulse bool
	pad float64
	lead float64
}

// Eight four-beat bars. Deliberate contrasts in rhythm, harmony and register:
// Cairn survey (spacious), interception (urgent), field (sparse tension),
// reserved briefing/resolution (not player base-management) track.
// Track IDs are stock roles; source existence does not prove event playback.
var scoreProfiles = []scoreProfile{
	{"gmgeo1", 32, [8]int{45, 41, 48, 43, 45, 41, 38, 45},
		[8][3]int{{57,60,64},{53,57,60},{60,64,67},{55,59,62},{57,60,64},{53,57,60},{50,53,57},{57,60,64}},
		[8][4]int{{69,0,72,76},{72,0,69,65},{67,72,0,76},{74,0,71,67},{69,76,72,0},{77,72,69,0},{74,0,69,65},{64,67,69,0}}, false, .95, .68},
	{"gminter", 24, [8]int{40,40,43,38,40,45,38,40},
		[8][3]int{{52,55,59},{52,55,58},{55,58,62},{50,53,57},{52,55,59},{57,60,64},{50,53,57},{52,55,59}},
		[8][4]int{{64,67,64,71},{64,70,67,64},{67,74,70,67},{65,62,69,65},{64,71,67,76},{69,72,76,72},{65,69,62,65},{67,64,71,64}}, true, .57, .9},
	{"gmtactic1", 32, [8]int{38,39,38,35,38,42,39,38},
		[8][3]int{{50,53,56},{51,54,58},{50,53,57},{47,50,54},{50,53,56},{54,57,60},{51,54,58},{50,53,57}},
		[8][4]int{{62,0,0,68},{0,63,0,0},{69,0,65,0},{59,0,0,66},{62,0,68,0},{0,66,0,72},{63,0,70,0},{65,0,62,0}}, true, .78, .45},
	{"gmenbase", 32, [8]int{48,43,45,41,48,40,41,48},
		[8][3]int{{60,64,67},{55,59,62},{57,60,64},{53,57,60},{60,64,67},{52,55,59},{53,57,60},{60,64,67}},
		[8][4]int{{72,76,0,79},{74,71,67,0},{69,72,76,0},{77,72,69,0},{72,76,79,76},{71,0,67,64},{65,69,72,0},{76,74,72,0}}, false, .9, .7},
}

func renderScore(p scoreProfile) []byte {
	n := p.seconds*scoreRate
	mix := make([]float64, n)
	bar := n/8
	// Envelopes use absolute sample positions and each oscillator starts
	// at zero; all note endpoints are zero. No global-time frequency jumps.
	note := func(start, length, pitch int, gain float64, kind int) {
		if pitch == 0 || length <= 1 { return }
		freq := 440*math.Pow(2, float64(pitch-69)/12)
		step := 2*math.Pi*freq/scoreRate
		attack, release := float64(length)*.12, float64(length)*.22
		if kind == 0 { attack,release = float64(length)*.25,float64(length)*.3 }
		if kind == 2 { attack,release = float64(length)*.04,float64(length)*.48 }
		phase := 0.0
		for i:=0;i<length && start+i<n;i++ {
			env:=math.Min(1,math.Min(float64(i)/attack,float64(length-1-i)/release))
			var v float64
			switch kind {
			case 0: v=.84*math.Sin(phase)+.16*math.Sin(2*phase)
			case 1: v=.73*math.Sin(phase)+.19*math.Sin(2*phase)+.08*math.Sin(3*phase)
			default: v=.9*math.Sin(phase)+.1*math.Sin(3*phase)
			}
			mix[start+i]+=gain*env*v
			phase+=step
		}
	}
	for i, root := range p.roots {
		start:=i*bar
		for _, pitch:=range p.chords[i] { note(start,bar,pitch,.052*p.pad,0) }
		for beat:=0;beat<4;beat++ {
			t0:=start+beat*bar/4
			t1:=start+(beat+1)*bar/4
			beatLen:=t1-t0
			if beat==0 || beat==2 || p.pulse { note(t0,beatLen,root,.105,0) }
			note(t0,beatLen,p.melody[i][beat],.09*p.lead,1)
			if p.pulse {
				note(t0,beatLen/3,root-12,.075,2)
				if beat==1 || beat==3 { note(t0+beatLen/2,beatLen/3,root+12,.038,2) }
			}
		}
	}
	b:=make([]byte,44+2*n)
	copy(b,"RIFF")
	binary.LittleEndian.PutUint32(b[4:],uint32(len(b)-8))
	copy(b[8:],"WAVEfmt ")
	binary.LittleEndian.PutUint32(b[16:],16)
	binary.LittleEndian.PutUint16(b[20:],1)
	binary.LittleEndian.PutUint16(b[22:],1)
	binary.LittleEndian.PutUint32(b[24:],scoreRate)
	binary.LittleEndian.PutUint32(b[28:],scoreRate*2)
	binary.LittleEndian.PutUint16(b[32:],2)
	binary.LittleEndian.PutUint16(b[34:],16)
	copy(b[36:],"data")
	binary.LittleEndian.PutUint32(b[40:],uint32(n*2))
	// Equal-format score with a deliberate headroom margin; do not normalize
	// each track independently, as that would erase their relative dynamics.
	for i,v:=range mix {
		fade:=math.Min(1,math.Min(float64(i),float64(n-1-i))/float64(scoreRate/8))
		v=math.Round(v*fade*32767)
		if math.Abs(v)>32767 { panic("score mix exceeded PCM headroom") }
		binary.LittleEndian.PutUint16(b[44+2*i:],uint16(int16(v)))
	}
	return b
}

var scoreCache struct {
	sync.Once
	tracks map[string][]byte
}

func originalScoreTracks() map[string][]byte {
	scoreCache.Do(func(){
		scoreCache.tracks=make(map[string][]byte,len(scoreProfiles))
		for _,p:=range scoreProfiles { scoreCache.tracks["SOUND/"+p.name+".wav"]=renderScore(p) }
	})
	// Each outputs() call owns its returned bytes.
	out:=make(map[string][]byte,len(scoreCache.tracks))
	for name,b:=range scoreCache.tracks { out[name]=append([]byte(nil),b...) }
	return out
}
