package main
import(
 "bytes"
 "encoding/json"
 "os"
 "path/filepath"
 "testing"
)
func testMaster()[]byte{return make([]byte,3*32)}
func TestAssemblyPreservesMasterAndRemapsAllReferences(t *testing.T){
 base:=testMaster();base[36]=0xc7
 master,n,e:=appendOriginalLOFT(base);if e!=nil{t.Fatal(e)}
 if n!=3||!bytes.Equal(master[:len(base)],base)||len(master)!=len(base)+160{t.Fatal("master was overwritten")}
 mcd,e:=roomMCD(n);if e!=nil{t.Fatal(e)}
 if mcd[mcdRecordSize+59]!=1 {t.Fatal("floor START_POINT byte absent")}
 if mcd[mcdRecordSize+53]!=0 {t.Fatal("floor tile type mutated")}
 damaged:=append([]byte(nil),mcd...);damaged[mcdRecordSize+59]=0
 if damaged[mcdRecordSize+59]!=0 || mcd[mcdRecordSize+59]!=1 {t.Fatal("START_POINT corruption negative failed")}
 if e=validateRoomBinary(roomMap(),mcd,master,n);e!=nil{t.Fatal(e)}
 for i:=6;i<12;i++{if int(mcd[5*mcdRecordSize+8+i])!=n{t.Fatal("half-height cover not empty above waist")}}
 for i:=0;i<6;i++{if int(mcd[5*mcdRecordSize+8+i])!=n+4{t.Fatal("half-height cover not solid below waist")}}
}
func TestAssemblyActualMapWallDoorCoverCoordinates(t *testing.T){
 mp:=roomMap();at:=func(x,y,part int)byte{return mp[3+4*(y*width+x)+part]}
 if at(5,1,2)!=19||at(4,1,2)!=17||at(4,9,2)!=17||at(1,5,1)!=18||at(9,5,1)!=18{t.Fatal("perimeter or door misplaced")}
 if at(3,3,3)!=5||at(6,6,3)!=6||at(2,2,3)!=0{t.Fatal("cover/route conflict")}
}
func TestAssemblyNegativeCorruptionAndInvalidBase(t *testing.T){
 if _,_,e:=appendOriginalLOFT([]byte{1});e==nil{t.Fatal("incomplete master accepted")}
 if _,_,e:=appendOriginalLOFT(make([]byte,255*32));e==nil{t.Fatal("LOFT ref overflow accepted")}
 loft,n,e:=appendOriginalLOFT(testMaster());if e!=nil{t.Fatal(e)}
 mcd,_:=roomMCD(n)
 missingSpawn:=append([]byte(nil),mcd...);missingSpawn[mcdRecordSize+59]=0
 if e:=validateRoomBinary(roomMap(),missingSpawn,loft,n);e==nil{t.Fatal("missing floor START_POINT passed validation")}
 blockedWalk:=append([]byte(nil),mcd...);blockedWalk[mcdRecordSize+39]=255
 if e:=validateRoomBinary(roomMap(),blockedWalk,loft,n);e==nil{t.Fatal("unwalkable floor passed validation")}
 bad:=append([]byte{},mcd...);bad[5*mcdRecordSize+8]=1
 if e:=validateRoomBinary(roomMap(),bad,loft,n);e==nil{t.Fatal("reference outside appended table accepted")}
 badMap:=roomMap();badMap[3+4*(2*width+2)+3]=6
 if e:=validateRoomBinary(badMap,mcd,loft,n);e==nil{t.Fatal("AI route on cover accepted")}
}
func TestAccessPanelPhasePingPong(t *testing.T){
 mcd,e:=roomMCD(3);if e!=nil{t.Fatal(e)}
 want:=[8]byte{20,21,18,22,22,18,21,20}
 entry:=mcd[accessPanel*mcdRecordSize:(accessPanel+1)*mcdRecordSize]
 for i:=0;i<8;i++{if entry[i]!=want[i]{t.Fatalf("access panel phase %d = %d, want %d",i,entry[i],want[i])}}
 for id:=1;id<roomRecords;id++{
  if id==accessPanel{continue}
  r:=mcd[id*mcdRecordSize:(id+1)*mcdRecordSize]
  for i:=1;i<8;i++{if r[i]!=r[0]{t.Fatalf("record %d unexpectedly animated at phase %d",id,i)}}
 }
 pck,tab,e:=roomTerrainPCK();if e!=nil{t.Fatal(e)}
 if len(tab)!=terrainFrames*4||terrainFrames!=23{t.Fatalf("TAB carries %d frames, want 23",len(tab)/4)}
 if len(pck)!=terrainFrames*(terrainSpriteWidth*terrainSpriteHeight+2){t.Fatalf("PCK size %d does not match %d frames",len(pck),terrainFrames)}
}
func TestAssemblyDeterministicHashLedgerAndNotNativeClaim(t *testing.T){
 a,b:=t.TempDir(),t.TempDir();for _,p:=range []string{a,b}{if e:=assembleRoom(testMaster(),p);e!=nil{t.Fatal(e)}}
 paths:=[]string{"MAPS/SFREL00.MAP","ROUTES/SFREL00.RMP","MAPS/SF_ROOM10.MAP","ROUTES/SF_ROOM10.RMP","TERRAIN/SFROOM.MCD","TERRAIN/SFROOM.PCK","TERRAIN/SFROOM.TAB","GEODATA/LOFTEMPS.DAT","room-assembly.json"}
 for _,p:=range paths{
  x,e:=os.ReadFile(filepath.Join(a,p));if e!=nil{t.Fatal(e)}
  y,e:=os.ReadFile(filepath.Join(b,p));if e!=nil{t.Fatal(e)}
  if !bytes.Equal(x,y){t.Fatal("nondeterministic",p)}
 }
 var m roomPackageManifest;raw,_:=os.ReadFile(filepath.Join(a,"room-assembly.json"));if e:=json.Unmarshal(raw,&m);e!=nil{t.Fatal(e)}
 if m.NativeLoadQualified||m.NativeDoorQualified||!m.SourceOnly||len(m.AssetSHA256)!=8{t.Fatal("false game qualification")}
}
