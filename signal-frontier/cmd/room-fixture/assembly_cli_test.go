package main
import (
 "bytes"
 "encoding/binary"
 "os"
 "path/filepath"
 "strings"
 "testing"
)
func originalCLIBaseLOFT()[]byte{
 b:=make([]byte,2048)
 for t:=0;t<64;t++{for y:=0;y<16;y++{
  var row uint16
  for x:=0;x<16;x++{if (t==1&&y==0)||(t==2&&x==0)||t==3||(t==4&&x>=4&&x<12&&y>=4&&y<12){row|=1<<uint(15-x)}}
  binary.LittleEndian.PutUint16(b[t*32+y*2:],row)
 }}
 return b
}
func TestOriginalAssemblyCLIRequiresCorrectBase(t *testing.T){
 root:=t.TempDir();base:=filepath.Join(root,"LOFTEMPS.DAT");out:=filepath.Join(root,"build")
 for _,tc:=range []struct{name string;raw []byte}{
  {"already-appended",make([]byte,69*32)},{"empty-original",make([]byte,2048)},{"truncated",make([]byte,32)},
  {"wrong-original-64-base",func()[]byte{b:=originalCLIBaseLOFT();b[32]^=2;return b}()},
 }{t.Run(tc.name,func(t *testing.T){
  if err:=os.WriteFile(base,tc.raw,0600);err!=nil{t.Fatal(err)}
  if err:=runAssemblyCLI([]string{base,out});err==nil{t.Fatal("invalid LOFT input admitted")}
  if _,err:=os.Stat(out);!os.IsNotExist(err){t.Fatal("invalid source emitted output")}
 })}
}
func TestAssemblyCLIBuildsActualEightResourceFilesAndRefusesOverwrite(t *testing.T){
 root:=t.TempDir();base:=filepath.Join(root,"LOFTEMPS.DAT")
 if err:=os.WriteFile(base,originalCLIBaseLOFT(),0600);err!=nil{t.Fatal(err)}
 outA,outB:=filepath.Join(root,"A"),filepath.Join(root,"B")
 if err:=runAssemblyCLI([]string{base,outA});err!=nil{t.Fatal(err)}
 if err:=runAssemblyCLI([]string{base,outB});err!=nil{t.Fatal(err)}
 for _,file:=range []string{
  "MAPS/SF_ROOM10.MAP","ROUTES/SF_ROOM10.RMP",
  "MAPS/SFREL00.MAP","ROUTES/SFREL00.RMP",
  "TERRAIN/SFROOM.MCD","TERRAIN/SFROOM.PCK","TERRAIN/SFROOM.TAB",
  "GEODATA/LOFTEMPS.DAT","room-assembly.json",
 }{
  a,e:=os.ReadFile(filepath.Join(outA,file));if e!=nil{t.Fatal(e)}
  b,e:=os.ReadFile(filepath.Join(outB,file));if e!=nil{t.Fatal(e)}
  if !bytes.Equal(a,b){t.Fatalf("nondeterministic original resource: %s",file)}
 }
 loft,e:=os.ReadFile(filepath.Join(outA,"GEODATA/LOFTEMPS.DAT"));if e!=nil{t.Fatal(e)}
 if len(loft)!=69*32{t.Fatalf("expected 64 base+5 added LOFT templates, got %d",len(loft))}
 if err:=runAssemblyCLI([]string{base,outA});err==nil||!strings.Contains(err.Error(),"overwrite"){t.Fatal("output overwrite was not refused")}
}
func TestAssemblyCLIRequiresArgs(t *testing.T){
 for _,args:=range [][]string{{},{"source"},{"source","out","extra"}}{
  if err:=runAssemblyCLI(args);err==nil{t.Fatalf("invalid args accepted: %v",args)}
 }
}
