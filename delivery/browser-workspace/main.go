// OXCE workspace manages an editable game and its saves without changing the engine.
package main

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

const maxArchiveBytes = 1 << 30

func root() string {
	if p := os.Getenv("OXCE_WORKSPACE_ROOT"); p != "" { return p }
	return ".oxce-workspace"
}

func initRoot(r string) error {
	for _, d := range []string{"config", "logs", "exports"} {
		if err := os.MkdirAll(filepath.Join(r,d),0700); err != nil {return err}
	}
	p:=filepath.Join(r,"config","options.cfg")
	f,err:=os.OpenFile(p,os.O_WRONLY|os.O_CREATE|os.O_EXCL,0600)
	if errors.Is(err,os.ErrExist) {return nil}; if err!=nil{return err}
	_,err=io.WriteString(f,"mods:\n  - id: signal-frontier\n    active: true\noptions:\n  playIntro: false\n  displayWidth: 960\n  displayHeight: 600\n  fullscreen: false\n  soundVolume: 64\n  musicVolume: 32\n  uiVolume: 48\n")
	closeErr:=f.Close(); if err!=nil{return err}; return closeErr
}

func safeName(n string) bool {
	return n!="" && !strings.Contains(n,"\\") && !strings.Contains(n,":") && !strings.HasPrefix(n,"/") && path.Clean(n)==strings.TrimSuffix(n,"/") && n!=".." && !strings.HasPrefix(n,"../") && !strings.Contains(n,"\x00")
}

func importGame(r, filename string) error {
	if err:=initRoot(r);err!=nil{return err}
	dest:=filepath.Join(r,"project")
	if _,err:=os.Lstat(dest);err==nil{return fmt.Errorf("project already exists; export your work and use a new workspace for another import") } else if !errors.Is(err,os.ErrNotExist){return err}
	z,err:=zip.OpenReader(filename);if err!=nil{return err};defer z.Close()
	seen:=map[string]bool{};var total uint64
	for _,f:=range z.File {
		name:=strings.TrimSuffix(f.Name,"/")
		if !safeName(f.Name)||seen[name]||f.Mode()&os.ModeSymlink!=0{return fmt.Errorf("unsafe or duplicate archive member: %q",f.Name)}
		seen[name]=true
		if f.UncompressedSize64>maxArchiveBytes || total>maxArchiveBytes-f.UncompressedSize64{return fmt.Errorf("archive exceeds 1 GiB limit")};total+=f.UncompressedSize64
		upper:=strings.ToUpper(name)
		if upper=="DATA/UFO"||strings.HasPrefix(upper,"DATA/UFO/")||upper=="DATA/TFTD"||strings.HasPrefix(upper,"DATA/TFTD/"){return fmt.Errorf("commercial game data is outside this standalone workspace package")}
	}
	if !seen["user/mods/signal-frontier/metadata.yml"]{return fmt.Errorf("archive lacks user/mods/signal-frontier/metadata.yml")}
	tmp,err:=os.MkdirTemp(r,".import-");if err!=nil{return err};defer os.RemoveAll(tmp)
	for _,f:=range z.File {
		p:=filepath.Join(tmp,filepath.FromSlash(f.Name));if f.FileInfo().IsDir(){if err:=os.MkdirAll(p,0700);err!=nil{return err};continue}
		if err:=os.MkdirAll(filepath.Dir(p),0700);err!=nil{return err}
		src,err:=f.Open();if err!=nil{return err}
		out,err:=os.OpenFile(p,os.O_WRONLY|os.O_CREATE|os.O_EXCL,0600);if err!=nil{src.Close();return err}
		_,copyErr:=io.Copy(out,io.LimitReader(src,maxArchiveBytes+1));err=out.Close();src.Close();if copyErr!=nil{return copyErr};if err!=nil{return err}
	}
	// Copy the pinned stock engine's ordinary resources, keeping game/source files editable.
	for _,name:=range []string{"common","standard"}{
		src:=filepath.Join(engineData(),name)
		if _,err:=os.Stat(src);err==nil {if err:=copyTree(src,filepath.Join(tmp,"data",name));err!=nil{return err}}
	}
	return os.Rename(tmp,dest)
}

func engineData() string {if p:=os.Getenv("OXCE_ENGINE_DATA");p!=""{return p};return "/opt/oxce/data"}
func engineBinary() string {if p:=os.Getenv("OXCE_ENGINE_BINARY");p!=""{return p};return "/opt/oxce/openxcom"}

func copyTree(src,dest string)error{
	return filepath.WalkDir(src,func(p string,d fs.DirEntry,e error)error{
		if e!=nil{return e};rel,e:=filepath.Rel(src,p);if e!=nil{return e};target:=filepath.Join(dest,rel)
		if d.Type()&os.ModeSymlink!=0{return fmt.Errorf("resource symlink rejected: %s",rel)}
		if d.IsDir(){return os.MkdirAll(target,0700)}
		if !d.Type().IsRegular(){return fmt.Errorf("nonregular resource: %s",rel)}
		// A restored editable package may already contain stock resources. Preserve
		// those bytes, including deliberate author edits, instead of overwriting them.
		if st,e:=os.Lstat(target);e==nil{if !st.Mode().IsRegular(){return fmt.Errorf("nonregular resource destination: %s",rel)};return nil}else if !errors.Is(e,os.ErrNotExist){return e}
		in,e:=os.Open(p);if e!=nil{return e};defer in.Close()
		out,e:=os.OpenFile(target,os.O_WRONLY|os.O_CREATE|os.O_EXCL,0600);if e!=nil{return e};_,e=io.Copy(out,in);ce:=out.Close();if e!=nil{return e};return ce
	})
}

func lock(r string)(*os.File,error){
	f,e:=os.OpenFile(filepath.Join(r,"session.lock"),os.O_CREATE|os.O_RDWR,0600);if e!=nil{return nil,e}
	if e=syscall.Flock(int(f.Fd()),syscall.LOCK_EX|syscall.LOCK_NB);e!=nil{f.Close();return nil,fmt.Errorf("another game/export operation is using this workspace")};return f,nil
}

func play(r string)error{
	if err:=initRoot(r);err!=nil{return err};f,err:=lock(r);if err!=nil{return err};defer f.Close()
	if _,err:=os.Stat(filepath.Join(r,"project","user","mods","signal-frontier","metadata.yml"));err!=nil{return fmt.Errorf("import a Signal Frontier game package first; see the bundled source receipt for its qualification status: %w",err)}
	if os.Getenv("DISPLAY")==""{return fmt.Errorf("no display session; open the browser desktop and use its terminal or configured workspace task")}
	log,err:=os.OpenFile(filepath.Join(r,"logs",time.Now().UTC().Format("20060102T150405.000000000Z")+".log"),os.O_CREATE|os.O_EXCL|os.O_WRONLY,0600);if err!=nil{return err};defer log.Close()
	abs,err:=filepath.Abs(r);if err!=nil{return err}
	c:=exec.Command(engineBinary(),"-data",filepath.Join(abs,"project","data"),"-user",filepath.Join(abs,"project","user"),"-config",filepath.Join(abs,"config"))
	c.Stdout=io.MultiWriter(os.Stdout,log);c.Stderr=io.MultiWriter(os.Stderr,log);c.Stdin=os.Stdin
	return c.Run()
}

func exportGame(r string)(string,error){
	if err:=initRoot(r);err!=nil{return "",err};f,err:=lock(r);if err!=nil{return "",err};defer f.Close()
	if _,err:=os.Stat(filepath.Join(r,"project"));err!=nil{return "",err}
	p:=filepath.Join(r,"exports","workspace-"+time.Now().UTC().Format("20060102T150405.000000000Z")+".zip")
	out,err:=os.OpenFile(p,os.O_WRONLY|os.O_CREATE|os.O_EXCL,0600);if err!=nil{return "",err}
	w:=zip.NewWriter(out)
	err=filepath.WalkDir(filepath.Join(r,"project"),func(p string,d fs.DirEntry,e error)error{
		if e!=nil{return e};if d.IsDir(){return nil};if !d.Type().IsRegular(){return fmt.Errorf("export refuses nonregular files: %s",p)}
		rel,e:=filepath.Rel(filepath.Join(r,"project"),p);if e!=nil{return e};dst,e:=w.Create(filepath.ToSlash(rel));if e!=nil{return e}
		src,e:=os.Open(p);if e!=nil{return e};defer src.Close();_,e=io.Copy(dst,src);return e
	});ce:=w.Close();oe:=out.Close();if err==nil{err=ce};if err==nil{err=oe};if err!=nil{os.Remove(p);return "",err};return p,nil
}

func check(r string)error{
	status:=map[string]any{"gameplay_qualified":false,"browser_audio_qualified":false,"workspace":r}
	engine,err:=os.Stat(engineBinary());status["engine_available"]=err==nil && engine.Mode().IsRegular() && engine.Mode()&0111!=0
	_,err=os.Stat(filepath.Join(r,"project","user","mods","signal-frontier","metadata.yml"));status["game_imported"]=err==nil
	status["display_connection"]=exec.Command("xdpyinfo").Run()==nil
	status["audio_connection"]=exec.Command("pactl","info").Run()==nil
	status["engine_log"]=filepath.Join(r,"project","user","openxcom.log")
	status["launch_logs"]=filepath.Join(r,"logs")
	issues:=[]map[string]string{}
	for _,c:=range []struct{key,action string}{
		{"engine_available","Rebuild the workspace container; the pinned stock executable is unavailable."},
		{"game_imported","Run workspace setup or import the game package into a new workspace."},
		{"display_connection","Open the private browser desktop; restart the workspace if its display did not start."},
		{"audio_connection","Open the private browser desktop; inspect the desktop service logs if PulseAudio is unavailable."},
	}{if status[c.key]!=true{issues=append(issues,map[string]string{"component":c.key,"action":c.action})}}
	status["issues"]=issues;status["ready"]=len(issues)==0
	if err:=json.NewEncoder(os.Stdout).Encode(status);err!=nil{return err}
	if len(issues)>0{return fmt.Errorf("workspace is not ready; follow the actions above, then rerun the environment check")}
	return nil
}

func main(){
	var err error
	if len(os.Args)<2 {err=fmt.Errorf("usage: oxce-workspace init | import GAME.zip | play | check | export; set OXCE_WORKSPACE_ROOT to select persistent workspace")}else{switch os.Args[1]{
	case "init":err=initRoot(root())
	case "import":if len(os.Args)!=3{err=fmt.Errorf("import requires one complete game ZIP")}else{err=importGame(root(),os.Args[2])}
	case "play":err=play(root())
	case "check":err=check(root())
	case "export":var p string;p,err=exportGame(root());if err==nil{fmt.Println(p)}
	default:err=fmt.Errorf("unknown command %q",os.Args[1])}}
	if err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
}
