package main

// runAssemblyCLI is a deliberately opt-in, source-only room/craft asset build.
// It consumes the original M1 64-template base (never an already-extended
// LOFTEMPS) and writes a new disposable output directory; no game install.
import (
    "crypto/sha256"
    "errors"
    "fmt"
    "os"
    "path/filepath"
)

func runAssemblyCLI(args []string) error {
    if len(args)!=2 || args[0]=="" || args[1]=="" {return errors.New("usage: room-fixture assemble <original-64-template-LOFTEMPS.DAT> <new-output-dir>")}
    baseFile,outDir:=args[0],args[1]
    base,err:=os.ReadFile(baseFile)
    if err!=nil{return fmt.Errorf("read source LOFT: %w",err)}
    if len(base)!=64*32 {return fmt.Errorf("expected exactly 64 original base LOFT templates (2048 bytes), got %d; refuse already-extended or wrong input",len(base))}
    const expectedM1BaseSHA256="e556bb032690bb8ec3cd1917f20efa90948f8b6264823efdcf778e7281127fee"
    if got:=fmt.Sprintf("%x",sha256.Sum256(base));got!=expectedM1BaseSHA256{return fmt.Errorf("original M1 LOFT base hash mismatch: %s",got)}
    occupied:=false
    for _,b:=range base {if b!=0{occupied=true;break}}
    if !occupied{return errors.New("original base LOFT has no physical geometry")}
    destination,err:=filepath.Abs(outDir)
    if err!=nil{return err}
    if _,err:=os.Lstat(destination);err==nil{return errors.New("refusing to overwrite an existing output path")}else if !errors.Is(err,os.ErrNotExist){return err}
    parent:=filepath.Dir(destination)
    if err:=os.MkdirAll(parent,0755);err!=nil{return err}
    scratch,err:=os.MkdirTemp(parent,".sf-g1-assembly-*")
    if err!=nil{return err}
    defer os.RemoveAll(scratch)
    if err:=assembleRoom(base,scratch);err!=nil{return err}
    // Single-writer output contract; never overwrite an existing path.
    if _,err:=os.Lstat(destination);err==nil{return errors.New("destination appeared during build; no publication")}else if !errors.Is(err,os.ErrNotExist){return err}
    if err:=os.Rename(scratch,destination);err!=nil{return fmt.Errorf("atomic candidate directory publish failed: %w",err)}
    return nil
}
