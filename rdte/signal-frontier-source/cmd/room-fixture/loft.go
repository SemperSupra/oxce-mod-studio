// Original SOURCE-ONLY LOFT voxel oracle. Not a complete game master LOFTEMPS.
// Pin: MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d.
// TileEngine::voxelCheck uses template*16+y and bit (15-x); MCD has 12 layers.
package main

import(
 "crypto/sha256"
 "encoding/binary"
 "encoding/hex"
 "encoding/json"
 "fmt"
 "os"
 "path/filepath"
)
const loftWidth=16
const loftRows=16
const loftHeight=24
const loftLayers=12
type loftShape string
const(
 loftEmpty loftShape="empty"
 loftNorth loftShape="north-edge"
 loftWest loftShape="west-edge"
 loftSolid loftShape="solid"
 loftCoverXY loftShape="half-cover-xy-template"
 loftHalfCover loftShape="half-cover"
)
var loftTemplateOrder=[]loftShape{loftEmpty,loftNorth,loftWest,loftSolid,loftCoverXY}
func loftOccupied(s loftShape,x,y,z int) bool{
 if x<0||x>=loftWidth||y<0||y>=loftRows||z<0||z>=loftHeight{return false}
 switch s{
 case loftEmpty:return false
 case loftNorth:return y==0
 case loftWest:return x==0
 case loftSolid:return true
 case loftCoverXY:return x>=4&&x<12&&y>=4&&y<12
 case loftHalfCover:return z<12&&x>=4&&x<12&&y>=4&&y<12
 }
 return false
}
func loftTemplate(s loftShape)([]byte,error){
 if s==loftHalfCover{return nil,fmt.Errorf("height-varying cover requires 12-layer MCD mapping")}
 switch s{case loftEmpty,loftNorth,loftWest,loftSolid,loftCoverXY:default:return nil,fmt.Errorf("unsupported loft shape")}
 b:=make([]byte,32)
 for y:=0;y<loftRows;y++{var word uint16;for x:=0;x<loftWidth;x++{if loftOccupied(s,x,y,0){word|=uint16(1)<<uint(15-x)}};binary.LittleEndian.PutUint16(b[2*y:],word)}
 return b,nil
}
func allLoftTemplates()([]byte,error){
 out:=make([]byte,0,len(loftTemplateOrder)*32)
 for _,s:=range loftTemplateOrder{b,err:=loftTemplate(s);if err!=nil{return nil,err};out=append(out,b...)}
 return out,nil
}
func loftSample(data []byte,id,x,y,z int)(bool,error){
 if id<0||x<0||x>=loftWidth||y<0||y>=loftRows||z<0||z>=loftHeight||len(data)%32!=0||id>=len(data)/32{return false,fmt.Errorf("invalid loft read")}
 word:=binary.LittleEndian.Uint16(data[id*32+2*y:])
 return word&(uint16(1)<<uint(15-x))!=0,nil
}
func loftLayerRefs(s loftShape)([loftLayers]uint8,error){
 var ids [loftLayers]uint8
 for i:=range ids{switch s{
 case loftEmpty:ids[i]=0
 case loftNorth:ids[i]=1
 case loftWest:ids[i]=2
 case loftSolid:ids[i]=3
 case loftHalfCover:if i<6{ids[i]=4}else{ids[i]=0}
 default:return ids,fmt.Errorf("invalid layer shape")
 }}
 return ids,nil
}
func verifyLoftGeometry(data []byte,s loftShape,ids [loftLayers]uint8)error{
 for z:=0;z<loftHeight;z++{for y:=0;y<loftRows;y++{for x:=0;x<loftWidth;x++{
  got,err:=loftSample(data,int(ids[z/2]),x,y,z);if err!=nil{return err}
  if got!=loftOccupied(s,x,y,z){return fmt.Errorf("geometry mismatch %s x%d y%d z%d",s,x,y,z)}
 }}}
 return nil
}
type loftManifest struct{
 Format string `json:"format"`
 Engine string `json:"engine"`
 SourceOnly bool `json:"sourceOnly"`
 NativeCollisionQualified bool `json:"nativeCollisionQualified"`
 VoxelSize [3]int `json:"voxelSize"`
 TemplateOrder []loftShape `json:"templateOrder"`
 SHA256 string `json:"sha256"`
}
func generateLoftFixture(dir string)error{
 raw,err:=allLoftTemplates();if err!=nil{return err}
 for _,s:=range []loftShape{loftEmpty,loftNorth,loftWest,loftSolid,loftHalfCover}{
  ids,e:=loftLayerRefs(s);if e!=nil{return e};if e=verifyLoftGeometry(raw,s,ids);e!=nil{return e}
 }
 if err:=os.MkdirAll(dir,0755);err!=nil{return err}
 path:=filepath.Join(dir,"original-source-loftemps.dat")
 if err:=os.WriteFile(path,raw,0644);err!=nil{return err}
 sum:=sha256.Sum256(raw)
 m:=loftManifest{Format:"oxce-content/loft-oracle/v0.1",Engine:"MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d",SourceOnly:true,NativeCollisionQualified:false,VoxelSize:[3]int{16,16,24},TemplateOrder:loftTemplateOrder,SHA256:hex.EncodeToString(sum[:])}
 j,err:=json.MarshalIndent(m,"","  ");if err!=nil{return err}
 return os.WriteFile(filepath.Join(dir,"manifest.json"),append(j,'\n'),0644)
}
