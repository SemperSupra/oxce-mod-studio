package main

import (
 "bytes"
 "crypto/sha256"
 "encoding/hex"
 "encoding/json"
 "os"
 "path/filepath"
 "testing"
)
func TestMapBinaryExactHeaderAndTileOrder(t *testing.T){
 b:=generateMAP();if len(b)!=3+10*10*4{t.Fatal(len(b))}
 if !bytes.Equal(b[:3],[]byte{10,10,1}){t.Fatalf("bad header %v",b[:3])}
 for i:=0;i<100;i++{if !bytes.Equal(b[3+i*4:7+i*4],[]byte{1,0,0,0}){t.Fatalf("tile %d",i)}}
}
func TestRouteBinaryAndLinks(t *testing.T){
 b,err:=generateRMP(points,links);if err!=nil{t.Fatal(err)}
 if len(b)!=24*len(points){t.Fatal(len(b))}
 for i,p:=range points{v:=b[i*24:i*24+24];if int(v[0])!=p.Y||int(v[1])!=p.X||v[2]!=0{t.Fatal("bad YXZ",i)}
  for j:=0;j<5;j++{a:=v[4+3*j];if j<len(links[i]){if int(a)!=links[i][j]||v[4+3*j+2]!=0{t.Fatal("bad edge",i,j)}}else if a!=255{t.Fatal("missing unused link marker")}}
 }
}
func TestGraphNegatives(t *testing.T){
 cases:=[]struct{name string;ps []point;edges [][]int}{
  {"offmap",[]point{{2,2,0},{10,0,0}},[][]int{{1},{0}}},
  {"oneway",[]point{{2,2,0},{7,2,0}},[][]int{{1},{}}},
  {"disconnected",[]point{{2,2,0},{7,2,0}},[][]int{{},{}}},
  {"duplicate",[]point{{2,2,0},{7,2,0}},[][]int{{1,1},{0}}},
  {"self",[]point{{2,2,0},{7,2,0}},[][]int{{0},{0}}},
 }
 for _,tc:=range cases{t.Run(tc.name,func(t *testing.T){if _,err:=generateRMP(tc.ps,tc.edges);err==nil{t.Fatal("expected failure")}})}
}
func TestManifestReproAndNonplayability(t *testing.T){
 a:=t.TempDir();b:=t.TempDir();for _,dir:=range []string{a,b}{if err:=write(dir);err!=nil{t.Fatal(err)}}
 for _,p:=range []string{"MAPS/SF_ROOM10.MAP","ROUTES/SF_ROOM10.RMP","manifest.json"}{
  x,e:=os.ReadFile(filepath.Join(a,p));if e!=nil{t.Fatal(e)};y,e:=os.ReadFile(filepath.Join(b,p));if e!=nil{t.Fatal(e)};if !bytes.Equal(x,y){t.Fatal("nondeterminism",p)}
 }
 var m manifest;buf,_:=os.ReadFile(filepath.Join(a,"manifest.json"));if err:=json.Unmarshal(buf,&m);err!=nil{t.Fatal(err)}
 if m.NativeLoadQualified||m.HasPhysicalWallOrCover||m.GeometryClass!="ORIGINAL_FLOOR_ONLY"{t.Fatal("false native claim")}
 for p,sum:=range m.Files{b,e:=os.ReadFile(filepath.Join(a,p));if e!=nil{t.Fatal(e)};h:=sha256.Sum256(b);if hex.EncodeToString(h[:])!=sum{t.Fatal("bad hash")}}
}
