package main

import("archive/zip";"encoding/json";"os";"path/filepath";"testing";"strings")

func archive(t *testing.T,entries map[string]string)string{t.Helper();p:=filepath.Join(t.TempDir(),"game.zip");f,e:=os.Create(p);if e!=nil{t.Fatal(e)};z:=zip.NewWriter(f);for n,s:=range entries{w,e:=z.Create(n);if e!=nil{t.Fatal(e)};w.Write([]byte(s))};if e=z.Close();e!=nil{t.Fatal(e)};f.Close();return p}
func game()map[string]string{return map[string]string{"user/mods/signal-frontier/metadata.yml":"id: signal-frontier\n","data/SF_ORIGINAL/keep.txt":"original","user/example.sav":"saved-state"}}
func TestWorkspaceRoundtripPreservesEditsAndSaves(t *testing.T){
	r:=t.TempDir();t.Setenv("OXCE_ENGINE_DATA",filepath.Join(t.TempDir(),"absent"));if e:=importGame(r,archive(t,game()));e!=nil{t.Fatal(e)}
	p:=filepath.Join(r,"project","user","mods","signal-frontier","metadata.yml");os.WriteFile(p,[]byte("edited"),0600)
	if e:=importGame(r,archive(t,game()));e==nil{t.Fatal("overwrote work")};b,_:=os.ReadFile(p);if string(b)!="edited"{t.Fatal("edit lost")}
	ex,e:=exportGame(r);if e!=nil{t.Fatal(e)};next:=t.TempDir();if e=importGame(next,ex);e!=nil{t.Fatal(e)}
	b,_=os.ReadFile(filepath.Join(next,"project","user","example.sav"));if string(b)!="saved-state"{t.Fatal("save lost")};b,_=os.ReadFile(filepath.Join(next,"project","user","mods","signal-frontier","metadata.yml"));if string(b)!="edited"{t.Fatal("edit lost on export")}
}
func TestImportRejectsTraversalAndCommercialAssets(t *testing.T){for _,bad:=range []string{"../outside","/tmp/outside","user\\escape", "data/UFO/asset.dat","data/tftd/asset.dat"}{t.Run(bad,func(t *testing.T){g:=game();g[bad]="bad";r:=t.TempDir();if e:=importGame(r,archive(t,g));e==nil{t.Fatalf("accepted %s",bad)};if _,e:=os.Stat(filepath.Join(r,"project"));!os.IsNotExist(e){t.Fatal("failed import published a project")}})}}
func TestBackupRefusesLiveSessionAndSymlinks(t *testing.T){r:=t.TempDir();t.Setenv("OXCE_ENGINE_DATA",filepath.Join(t.TempDir(),"absent"));if e:=importGame(r,archive(t,game()));e!=nil{t.Fatal(e)};l,e:=lock(r);if e!=nil{t.Fatal(e)};if _,e=exportGame(r);e==nil{t.Fatal("backed up live session")};l.Close();os.Symlink("/etc/passwd",filepath.Join(r,"project","escaped"));if _,e=exportGame(r);e==nil{t.Fatal("exported symlink")}}
func TestInitPreservesPreferences(t *testing.T){r:=t.TempDir();if e:=initRoot(r);e!=nil{t.Fatal(e)};p:=filepath.Join(r,"config","options.cfg");os.WriteFile(p,[]byte("custom"),0600);initRoot(r);b,_:=os.ReadFile(p);if string(b)!="custom"{t.Fatal("overwrote preferences")}}
func TestMissingGameIsExplicit(t *testing.T){r:=t.TempDir();if e:=play(r);e==nil||!strings.Contains(e.Error(),"import"){t.Fatal(e)}}
func TestRestorePreservesEditedBundledResources(t *testing.T){
	engine:=t.TempDir();os.MkdirAll(filepath.Join(engine,"common"),0700);os.WriteFile(filepath.Join(engine,"common","Font.dat"),[]byte("stock"),0600);t.Setenv("OXCE_ENGINE_DATA",engine)
	r:=t.TempDir();if e:=importGame(r,archive(t,game()));e!=nil{t.Fatal(e)};os.WriteFile(filepath.Join(r,"project","data","common","Font.dat"),[]byte("edited"),0600)
	backup,e:=exportGame(r);if e!=nil{t.Fatal(e)};next:=t.TempDir();if e=importGame(next,backup);e!=nil{t.Fatal(e)};b,e:=os.ReadFile(filepath.Join(next,"project","data","common","Font.dat"));if e!=nil||string(b)!="edited"{t.Fatalf("resource edit lost: %q, %v",b,e)}
}
func TestEnvironmentCheckReportsFailureAndLogLocations(t *testing.T){
	r:=t.TempDir();t.Setenv("OXCE_ENGINE_BINARY",filepath.Join(r,"missing-engine"));t.Setenv("PATH",r)
	out,e:=os.CreateTemp(t.TempDir(),"status-");if e!=nil{t.Fatal(e)};old:=os.Stdout;os.Stdout=out
	e=check(r);os.Stdout=old;out.Close();if e==nil{t.Fatal("missing runtime reported success")}
	b,readErr:=os.ReadFile(out.Name());if readErr!=nil{t.Fatal(readErr)};var result map[string]any
	if e=json.Unmarshal(b,&result);e!=nil{t.Fatal(e)}
	if result["ready"]!=false || result["engine_available"]!=false{t.Fatalf("false readiness: %s",b)}
	if result["engine_log"]!=filepath.Join(r,"project","user","openxcom.log"){t.Fatal("engine log location missing")}
	issues,ok:=result["issues"].([]any);if !ok||len(issues)!=4{t.Fatalf("missing actionable issues: %s",b)}
}
