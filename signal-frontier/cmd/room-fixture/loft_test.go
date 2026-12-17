package main

import(
 "bytes"
 "encoding/binary"
 "os"
 "path/filepath"
 "testing"
)
func TestLoftSourceOrientation(t *testing.T){
 raw,err:=allLoftTemplates();if err!=nil{t.Fatal(err)}
 if len(raw)!=160{t.Fatalf("template bytes: %d",len(raw))}
 for y:=0;y<16;y++{
  wantNorth:=uint16(0);if y==0{wantNorth=0xffff}
  if binary.LittleEndian.Uint16(raw[32+y*2:])!=wantNorth{t.Fatal("north row",y)}
  if binary.LittleEndian.Uint16(raw[64+y*2:])!=0x8000{t.Fatal("west bit orientation",y)}
  if binary.LittleEndian.Uint16(raw[96+y*2:])!=0xffff{t.Fatal("solid row",y)}
 }
}
func TestLoftShapeRoundtrip(t *testing.T){
 raw,_:=allLoftTemplates()
 for _,shape:=range []loftShape{loftEmpty,loftNorth,loftWest,loftSolid,loftHalfCover}{
  ids,err:=loftLayerRefs(shape);if err!=nil{t.Fatal(err)}
  if err:=verifyLoftGeometry(raw,shape,ids);err!=nil{t.Fatal(err)}
 }
}
func TestLoftHostileMutations(t *testing.T){
 raw,_:=allLoftTemplates()
 if _,err:=loftTemplate(loftHalfCover);err==nil{t.Fatal("height variation silently flattened")}
 if _,err:=loftTemplate("unsupported");err==nil{t.Fatal("unknown shape accepted")}
 for _,q:=range []struct{id,x,y,z int}{{5,0,0,0},{0,16,0,0},{0,0,-1,0},{0,0,0,24}}{
  if _,err:=loftSample(raw,q.id,q.x,q.y,q.z);err==nil{t.Fatal("invalid index",q)}
 }
 ids,_:=loftLayerRefs(loftHalfCover);ids[6]=3
 if err:=verifyLoftGeometry(raw,loftHalfCover,ids);err==nil{t.Fatal("wrong cover height accepted")}
 mutated:=append([]byte{},raw...);mutated[65]=0
 westRefs,_:=loftLayerRefs(loftWest)
 if err:=verifyLoftGeometry(mutated,loftWest,westRefs);err==nil{t.Fatal("modified west edge accepted")}
}
func TestLoftDeterministicSourceOnly(t *testing.T){
 a,b:=t.TempDir(),t.TempDir()
 for _,path:=range []string{a,b}{if err:=generateLoftFixture(path);err!=nil{t.Fatal(err)}}
 for _,path:=range []string{"original-source-loftemps.dat","manifest.json"}{
  x,e:=os.ReadFile(filepath.Join(a,path));if e!=nil{t.Fatal(e)}
  y,e:=os.ReadFile(filepath.Join(b,path));if e!=nil{t.Fatal(e)}
  if !bytes.Equal(x,y){t.Fatal("nondeterministic",path)}
 }
}
