package main

import "testing"

// Source-only portability check: an original, hash-approved resource can still
// be unextractable or ambiguous on Windows if the staging gate trusts the path.
func TestRejectNonportableApprovedSourcePaths(t *testing.T) {
 for _,p:=range []string{
  "data/SF_ORIGINAL/TERRAIN/CON.MCD",
  "data/SF_ORIGINAL/MAPS/aux.map",
  "data/SF_ORIGINAL/MAPS/scene. ",
  "data/SF_ORIGINAL/GEOGRAPH/banner?.SCR",
  "user/mods/signal-frontier/Language/COM1.yml",
  "data/SF_ORIGINAL/ROUTES/x\t.RMP",
  "data/SF_ORIGINAL/UFOGRAPH/name<bad.PCK",
  "data/SF_ORIGINAL/TERRAIN/faux*.MCD",
 } {
  if err:=safePath(p);err==nil{t.Errorf("accepted nonportable original resource %q",p)}
 }
}
func TestKeepActualSignalFrontierSourcePaths(t *testing.T) {
 for _,p:=range []string{
  "data/SF_ORIGINAL/TERRAIN/SFROOM.MCD",
  "user/mods/signal-frontier/Language/en-US.yml",
  "data/SF_ORIGINAL/GEODATA/PALETTES.DAT",
 } {
  if err:=safePath(p);err!=nil{t.Fatalf("refused original %s: %v",p,err)}
 }
}
