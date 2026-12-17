package main

// Independent consumer-side source-format review of room assets, pinned to
// MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d.
// Reproduces SurfaceSet::loadPck and MapDataSet::loadData read semantics,
// independently of the fixture producer's own validateRoomBinary helper.
// Source-format evidence only: not actual OXCE engine collision/gameplay.
import (
 "encoding/binary"
 "errors"
 "fmt"
 "testing"
)

func reviewDecodePCK(pck,tab []byte)([][]byte,error){
 if len(tab)<4||len(tab)%4!=0||len(pck)==0{return nil,errors.New("missing or unaligned PCK/TAB")}
 n:=len(tab)/4
 starts:=make([]int,n)
 for i:=range starts{
  starts[i]=int(binary.LittleEndian.Uint32(tab[i*4:]))
  if starts[i]<0||starts[i]>=len(pck)||i>0&&starts[i]<=starts[i-1]{return nil,fmt.Errorf("invalid TAB offset %d",i)}
 }
 if starts[0]!=0{return nil,errors.New("unexpected TAB format: first offset must be zero for 32-bit offsets")}
 frames:=make([][]byte,0,n)
 for i,start:=range starts{
  end:=len(pck);if i+1<n{end=starts[i+1]}
  if start>=end{return nil,fmt.Errorf("empty PCK frame %d",i)}
  cursor:=start
  initial:=int(pck[cursor]);cursor++
  decoded:=make([]byte,initial*32)
  terminated:=false
  for cursor<end{
   value:=pck[cursor];cursor++
   if value==255{terminated=true;break}
   if value==254{
    if cursor>=end{return nil,fmt.Errorf("truncated PCK transparent run %d",i)}
    run:=int(pck[cursor]);cursor++
    decoded=append(decoded,make([]byte,run)...)
   }else{decoded=append(decoded,value)}
   if len(decoded)>1280{return nil,fmt.Errorf("PCK pixel overflow %d",i)}
  }
  if !terminated||cursor!=end||len(decoded)!=1280{return nil,fmt.Errorf("invalid PCK frame %d length=%d terminated=%v",i,len(decoded),terminated)}
  frames=append(frames,decoded)
 }
 return frames,nil
}

func reviewMCDMapContract(mp,mcd,loft []byte,frameCount int,baseTemplates int)error{
 if len(mp)!=403||mp[0]!=10||mp[1]!=10||mp[2]!=1{return errors.New("invalid MAP")}
 if len(mcd)!=21*62||len(loft)%32!=0||baseTemplates<1||frameCount!=20{return errors.New("bad MCD/PCK/LOFT dimensions")}
 nloft:=len(loft)/32
 for i:=0;i<21;i++{
  e:=mcd[i*62:(i+1)*62]
  for _,sprite:=range e[:8]{if int(sprite)>=frameCount{return fmt.Errorf("bad sprite ref at MCD %d",i)}}
  for _,ref:=range e[8:20]{if int(ref)>=nloft{return fmt.Errorf("bad LOFT ref at MCD %d",i)}}
  if (i==4||i==19)&&(e[35]!=1||e[31]!=1||e[53]!=2){return errors.New("door missing real MCD door/LOS/type bits")}
 }
 for pos:=0;pos<100;pos++{
  for part:=0;part<4;part++{
   id:=int(mp[3+4*pos+part]);if id==0{continue}
   if id>=21||int(mcd[id*62+53])!=part{return fmt.Errorf("MAP/MCD Tile_Type mismatch tile=%d part=%d index=%d",pos,part,id)}
  }
 }
 return nil
}

func TestIndependentEngineConsumerPositive(t *testing.T){
 pck,tab,err:=roomTerrainPCK();if err!=nil{t.Fatal(err)}
 frames,err:=reviewDecodePCK(pck,tab);if err!=nil{t.Fatal(err)}
 if len(frames)!=20{t.Fatal("missing terrain sprite frames")}
 base:=make([]byte,3*32)
 loft,n,err:=appendOriginalLOFT(base);if err!=nil{t.Fatal(err)}
 mcd,err:=roomMCD(n);if err!=nil{t.Fatal(err)}
 if err:=reviewMCDMapContract(roomMap(),mcd,loft,len(frames),n);err!=nil{t.Fatal(err)}
}
func TestIndependentEngineConsumerCorruption(t *testing.T){
 pck,tab,_:=roomTerrainPCK()
 tests:=[]struct{name string;pck,tab []byte}{
  {"missing-terminal",append([]byte(nil),pck[:len(pck)-1]...),tab},
  {"bad-offset",pck,func()[]byte{b:=append([]byte(nil),tab...);binary.LittleEndian.PutUint32(b[4:8],0);return b}()},
  {"truncated-run",[]byte{254},[]byte{0,0,0,0}},
  {"pixel-overrun",append(append([]byte{0},make([]byte,1281)...),255),[]byte{0,0,0,0}},
 }
 for _,tt:=range tests{t.Run(tt.name,func(t *testing.T){if _,err:=reviewDecodePCK(tt.pck,tt.tab);err==nil{t.Fatal("accepted invalid PCK")}})}
 base:=make([]byte,3*32);loft,n,_:=appendOriginalLOFT(base);mcd,_:=roomMCD(n)
 badType:=append([]byte(nil),mcd...);badType[4*62+53]=3
 if err:=reviewMCDMapContract(roomMap(),badType,loft,20,n);err==nil{t.Fatal("door Tile_Type corruption passed")}
 badFrame:=append([]byte(nil),mcd...);badFrame[2*62]=99
 if err:=reviewMCDMapContract(roomMap(),badFrame,loft,20,n);err==nil{t.Fatal("invalid sprite frame accepted")}
 badLoft:=append([]byte(nil),mcd...);badLoft[5*62+8]=255
 if err:=reviewMCDMapContract(roomMap(),badLoft,loft,20,n);err==nil{t.Fatal("invalid loft index accepted")}
 badPart:=append([]byte(nil),roomMap()...);badPart[3+4*(5*10+5)+1]=2
 if err:=reviewMCDMapContract(badPart,mcd,loft,20,n);err==nil{t.Fatal("part mismatch accepted")}
}
