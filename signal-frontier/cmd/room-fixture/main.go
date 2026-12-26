// Command room-fixture writes an original floor-only OXCE MAP/RMP candidate.
// It intentionally does not claim collision, wall or cover realization: these
// require tested MCD/LOFT materialization before a playable-room claim.
package main

import (
 "crypto/sha256"
 "encoding/hex"
 "encoding/json"
 "errors"
 "fmt"
 "os"
 "path/filepath"
)

const (
 width=10
 length=10
 height=1
 floorMCD=1 // Existing original SIGNALRELAY floor in public native RDTE, NOT an in-engine acceptance.
)

type point struct {X int `json:"x"`;Y int `json:"y"`;Z int `json:"z"`}
type node struct {Position point `json:"position"`; Links []int `json:"links"`}
type manifest struct {
 Format string `json:"format"`
 EngineCommit string `json:"engineCommit"`
 SourceMCD string `json:"sourceMCD"`
 GeometryClass string `json:"geometryClass"`
 RoomWidth int `json:"roomWidth"`
 RoomLength int `json:"roomLength"`
 RoomHeight int `json:"roomHeight"`
 HasPhysicalWallOrCover bool `json:"hasPhysicalWallOrCover"`
 NativeLoadQualified bool `json:"nativeLoadQualified"`
 Files map[string]string `json:"filesSHA256"`
}

// Four spawn anchors (player 0,3; hostile 1,2), plus two patrol-only
// waypoints (4,5). Stock non-scout patrol ignores node ID 0 and occupied
// destinations: four occupied spawn anchors alone form no usable patrol path.
var points=[]point{{2,2,0},{7,2,0},{7,7,0},{2,7,0},{5,2,0},{5,7,0}}
var links=[][]int{{1,3,4},{0,2,4},{1,3,5},{0,2,5},{0,1,5},{2,3,4}}

func validateTopology(ps []point,edges [][]int)error{
 if len(ps)<2||len(ps)>251||len(ps)!=len(edges){return errors.New("bad node count")}
 positions:=map[point]int{}
 for i,p:=range ps {
  if p.X<0||p.X>=width||p.Y<0||p.Y>=length||p.Z<0||p.Z>=height{return fmt.Errorf("node %d out of bounds",i)}
  if prior,exists:=positions[p];exists{return fmt.Errorf("coincident distinct route nodes %d and %d",prior,i)}
  positions[p]=i
  if len(edges[i])>5{return fmt.Errorf("node %d has over five links",i)}
  seen:=map[int]bool{}
  for _,v:=range edges[i]{if v<0||v>=len(ps)||v==i||seen[v]{return fmt.Errorf("invalid node link %d->%d",i,v)};seen[v]=true}
 }
 for i,es:=range edges{for _,j:=range es{rev:=false;for _,k:=range edges[j]{if k==i{rev=true;break}};if !rev{return fmt.Errorf("one-way link %d->%d",i,j)}}}
 seen:=make([]bool,len(ps));seen[0]=true;q:=[]int{0}
 for len(q)>0{n:=q[0];q=q[1:];for _,k:=range edges[n]{if !seen[k]{seen[k]=true;q=append(q,k)}}}
 for i,v:=range seen{if !v{return fmt.Errorf("disconnected node %d",i)}}
 return nil
}

// Header is Y,X,Z; tile records are X-fastest, then Y, top Z first.
// Each record references floor, west wall, north wall, object MCD entries.
func generateMAP()[]byte{
 out:=make([]byte,3+width*length*height*4)
 out[0],out[1],out[2]=length,width,height
 for i:=0;i<width*length*height;i++{out[3+i*4]=floorMCD}
 return out
}

// OXCE loadRMP interprets bytes as Y,X,Z and five (node, distance, type)
// triples; byte FF marks unused edges, not node 0.
func generateRMP(ps []point,edges [][]int)([]byte,error){
 if err:=validateTopology(ps,edges);err!=nil{return nil,err}
 out:=make([]byte,len(ps)*24)
 for i,p:=range ps{
  r:=out[i*24:(i+1)*24]
  r[0],r[1],r[2]=byte(p.Y),byte(p.X),byte(height-1-p.Z)
  for j:=0;j<5;j++{
   at:=4+j*3
   r[at]=255
   if j<len(edges[i]){
    target:=edges[i][j];r[at]=byte(target)
    dx:=ps[target].X-p.X;if dx<0{dx=-dx}
    dy:=ps[target].Y-p.Y;if dy<0{dy=-dy}
    // Euclidean reachability is subject to engine validation; a zero link
    // length would be suspicious in this original fixed-seed fixture.
    distance:=dx+dy;if distance<1||distance>255{return nil,errors.New("invalid edge distance")}
    r[at+1]=byte(distance);r[at+2]=0
   }
  }
  r[19]=0
  // Stock OXCE getSpawnNode requires positive weight only at spawn anchors.
  // Patrol-only nodes never spawn units, leaving vacant AI destinations.
  if i==0||i==3 {r[20]=1} else {r[20]=0}
  if r[20]==0 {r[21]=1} else {r[21]=0}
  r[22]=0
  if i<4 {r[23]=1} else {r[23]=0}
 }
 return out,nil
}

func write(root string)error{
 rmp,err:=generateRMP(points,links);if err!=nil{return err}
 files:=map[string][]byte{"MAPS/SF_ROOM10.MAP":generateMAP(),"ROUTES/SF_ROOM10.RMP":rmp}
 m:=manifest{Format:"oxce-content/room-fixture/v0.1",EngineCommit:"668880bb756852f0734cfe92e438e400080a2f4d",SourceMCD:"original-SIGNALRELAY-BLANKS-floor-MCD-index-1",GeometryClass:"ORIGINAL_FLOOR_ONLY",RoomWidth:width,RoomLength:length,RoomHeight:height,HasPhysicalWallOrCover:false,NativeLoadQualified:false,Files:map[string]string{}}
 for _,path:=range []string{"MAPS/SF_ROOM10.MAP","ROUTES/SF_ROOM10.RMP"}{
  b:=files[path];sum:=sha256.Sum256(b);m.Files[path]=hex.EncodeToString(sum[:]);dest:=filepath.Join(root,path)
  if err:=os.MkdirAll(filepath.Dir(dest),0755);err!=nil{return err}
  if err:=os.WriteFile(dest,b,0644);err!=nil{return err}
 }
 b,err:=json.MarshalIndent(m,"","  ");if err!=nil{return err};b=append(b,'\n')
 return os.WriteFile(filepath.Join(root,"manifest.json"),b,0644)
}
func main(){
 if len(os.Args)>1 && os.Args[1]=="assemble"{
  if err:=runAssemblyCLI(os.Args[2:]);err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
  fmt.Println("generated original SFROOM and SFREL00 assets; NATIVE_STOCK_Q4_NOT_RUN")
  return
 }
 if len(os.Args)>1 && os.Args[1]=="probe-xeno"{
  if err:=runXenoProbeCLI(os.Args[2:]);err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
  return
 }
 root:=".out/room-fixture";if len(os.Args)>1{root=os.Args[1]}
 if err:=write(root);err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
 fmt.Println("generated original floor-only MAP/RMP; WALL_COLLISION_AND_NATIVE_LOAD_NOT_QUALIFIED")
}
