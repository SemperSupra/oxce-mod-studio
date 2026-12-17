package main

// Original SOURCE-ONLY OXCE room package; never installs output automatically.
// The caller must supply an admitted LOFTEMPS master; original offsets survive.
import (
 "crypto/sha256"
 "encoding/binary"
 "encoding/hex"
 "encoding/json"
 "errors"
 "fmt"
 "os"
 "path/filepath"
 "sort"
)

const mcdRecordSize=62
const terrainSpriteWidth=32
const terrainSpriteHeight=40
var roomSourceKinds=[]string{"blank","floor","north-wall","west-wall","door-north","half-cover","solid-cover"}
type roomPackageManifest struct {
 Format string `json:"format"`
 PinnedEngine string `json:"pinnedEngine"`
 SourceOnly bool `json:"sourceOnly"`
 NativeLoadQualified bool `json:"nativeLoadQualified"`
 NativeDoorQualified bool `json:"nativeDoorQualified"`
 BaseLOFTSHA256 string `json:"baseLoftSHA256"`
 BaseTemplateCount int `json:"baseTemplateCount"`
 AppendedTemplateCount int `json:"appendedTemplateCount"`
 MapBlock [3]int `json:"mapBlock"`
 WallAndCoverSemantics string `json:"wallAndCoverSemantics"`
 AssetSHA256 map[string]string `json:"assetSHA256"`
}
func roomMap()[]byte{
 out:=generateMAP()
 for i:=3;i<len(out);i+=4{out[i]=fieldFloor}
 for y:=1;y<=9;y++{for x:=1;x<=9;x++{
  i:=3+4*(y*width+x)
  switch {case y==1&&x==5:out[i+2]=accessPanel;case y==1||y==9:out[i+2]=northPanel}
  if x==1||x==9{out[i+1]=westPanel}
 }}
 out[3+4*(3*width+3)+3]=5
 out[3+4*(6*width+6)+3]=6
 return out
}
func roomMCD(baseTemplateCount int)([]byte,error){
 if baseTemplateCount<1||baseTemplateCount+4>=256{return nil,errors.New("LOFT template table exceeds 8-bit MCD index")}
 b:=make([]byte,roomRecords*mcdRecordSize)
 for id:=1;id<len(roomSourceKinds);id++{
  entry:=b[id*mcdRecordSize:(id+1)*mcdRecordSize]
  for frame:=0;frame<8;frame++{entry[frame]=byte(id)}
  shape:=0
  switch id{case 2,4:shape=1;case 3:shape=2;case 5:shape=4;case 6:shape=3}
  for layer:=0;layer<12;layer++{
   active:=shape
   if id==5&&layer>=6{active=0}
   entry[8+layer]=byte(baseTemplateCount+active)
  }
  entry[39],entry[40],entry[41]=4,4,4
  entry[42]=8
  switch id{
  case 1:entry[53]=0;entry[59]=1 // Stock OXCE START_POINT: walkable floor spawn precondition
  case 2:entry[53]=2;entry[31]=1;entry[33]=1
  case 3:entry[53]=1;entry[31]=1;entry[33]=1
  case 4:entry[53]=2;entry[31]=1;entry[33]=1;entry[35]=1
  case 5,6:entry[53]=3;entry[31]=1
  }
 }
 addExtractionRecords(b)
 return b,nil
}
func roomTerrainPCK()([]byte,[]byte,error){
 pck:=make([]byte,0,terrainFrames*(terrainSpriteWidth*terrainSpriteHeight+2))
 tab:=make([]byte,terrainFrames*4)
 for id:=0;id<terrainFrames;id++{
  binary.LittleEndian.PutUint32(tab[id*4:],uint32(len(pck)))
  frame:=roomArtFrame(id) // material shading only; never alter MCD/LOFT roles
  pck=append(pck,0)
  pck=append(pck,frame[:]...)
  pck=append(pck,255)
 }
 return pck,tab,nil
}
func appendOriginalLOFT(base []byte)([]byte,int,error){
 if len(base)<32||len(base)%32!=0{return nil,0,errors.New("base LOFTEMPS not complete 16x16 templates")}
 count:=len(base)/32
 if count+5>256{return nil,0,errors.New("appended LOFT indices exceed MCD uint8 table")}
 extra,err:=allLoftTemplates();if err!=nil{return nil,0,err}
 out:=append(append([]byte(nil),base...),extra...)
 return out,count,nil
}
func validateRoomBinary(mp,mcd,loft []byte,baseCount int)error{
 if len(mp)!=403||len(mcd)!=roomRecords*mcdRecordSize||len(loft)%32!=0||baseCount<1{return errors.New("invalid room artifact size")}
 if mp[0]!=10||mp[1]!=10||mp[2]!=1{return errors.New("incorrect map dimensions")}
 if mcd[mcdRecordSize+59]!=1||mcd[mcdRecordSize+53]!=0||mcd[mcdRecordSize+39]==255{return errors.New("floor fails stock spawn START_POINT/walkability precondition")}
 for i:=3;i<len(mp);i+=4{if mp[i]!=fieldFloor{return fmt.Errorf("field tile %d has wrong floor", (i-3)/4)}}
 for id:=fieldFloor;id<roomRecords;id++{
  if id>=northPanel && id<=accessPanel{continue}
  entry:=mcd[id*mcdRecordSize:(id+1)*mcdRecordSize]
  if entry[53]!=0||entry[39]!=4{return fmt.Errorf("invalid walkable floor %d",id)}
  if id==fieldFloor && entry[59]!=0 || id>=deckFloor && entry[59]!=1{return fmt.Errorf("wrong extraction marker on floor %d",id)}
 }
 if int(mcd[4*mcdRecordSize+35])!=1{return errors.New("door flag missing")}
 if mp[3+4*(3*width+3)+3]!=5||mp[3+4*(6*width+6)+3]!=6{return errors.New("cover object placement missing")}
 for id:=1;id<roomRecords;id++{
  item:=mcd[id*mcdRecordSize:(id+1)*mcdRecordSize]
  for layer:=0;layer<12;layer++{
   ref:=int(item[8+layer])
   if ref<baseCount||ref>=baseCount+5{return fmt.Errorf("MCD LOFT ref out of appended range: obj%d layer%d",id,layer)}
  }
 }
 for _,pos:=range points{if mp[3+4*(pos.Y*width+pos.X)+3]!=0{return errors.New("AI route intersects cover")}}
 return nil
}
func assembleRoom(base []byte,dir string)error{
 loft,count,err:=appendOriginalLOFT(base);if err!=nil{return err}
 mcd,err:=roomMCD(count);if err!=nil{return err}
 mp:=roomMap();rmp,err:=generateRMP(points,links);if err!=nil{return err}
 for i:=0;i<len(points);i++{
  entry:=rmp[i*24:(i+1)*24]
  wantRank,wantWeight:=byte(0),byte(0)
  if i==0||i==3{wantRank=1}
  if i<4{wantWeight=1}
  if entry[20]!=wantRank||entry[23]!=wantWeight{return fmt.Errorf("RMP node %d fails role/weight precondition",i)}
  if wantWeight==0&&entry[21]==0{return fmt.Errorf("RMP patrol-only node %d is not a patrol destination",i)}
 }
 pck,tab,err:=roomTerrainPCK();if err!=nil{return err}
 if err:=validateRoomBinary(mp,mcd,loft,count);err!=nil{return err}
 craftDeck,craftRoute:=craftMAP(),[]byte(nil)
 craftRoute,err=craftRMP();if err!=nil{return err}
 files:=map[string][]byte{
  "MAPS/SFREL00.MAP":craftDeck,"ROUTES/SFREL00.RMP":craftRoute,
  "MAPS/SF_ROOM10.MAP":mp,"ROUTES/SF_ROOM10.RMP":rmp,
  "TERRAIN/SFROOM.MCD":mcd,"TERRAIN/SFROOM.PCK":pck,
  "TERRAIN/SFROOM.TAB":tab,"GEODATA/LOFTEMPS.DAT":loft,
 }
 sum:=sha256.Sum256(base)
 m:=roomPackageManifest{Format:"oxce-content/room-assembly/v0.1",
  PinnedEngine:"MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d",
  SourceOnly:true,NativeLoadQualified:false,NativeDoorQualified:false,
  BaseLOFTSHA256:hex.EncodeToString(sum[:]),BaseTemplateCount:count,AppendedTemplateCount:5,
  MapBlock:[3]int{10,10,1},WallAndCoverSemantics:"provisional OXCE byte contracts; real engine still required",
  AssetSHA256:map[string]string{},
 }
 keys:=make([]string,0,len(files));for k:=range files{keys=append(keys,k)};sort.Strings(keys)
 for _,name:=range keys{
  path:=filepath.Join(dir,name);if err:=os.MkdirAll(filepath.Dir(path),0755);err!=nil{return err}
  data:=files[name];if err:=os.WriteFile(path,data,0644);err!=nil{return err}
  digest:=sha256.Sum256(data);m.AssetSHA256[name]=hex.EncodeToString(digest[:])
 }
 raw,err:=json.MarshalIndent(m,"","  ");if err!=nil{return err}
 return os.WriteFile(filepath.Join(dir,"room-assembly.json"),append(raw,'\n'),0644)
}
