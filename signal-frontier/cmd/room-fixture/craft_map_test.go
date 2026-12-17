package main
import (
 "bytes"
 "testing"
)
func TestCraftOriginalMapAndFourPlayerSpawnNodes(t *testing.T){
 deck:=craftMAP();rmp,err:=craftRMP();if err!=nil{t.Fatal(err)}
 if err:=validateCraftDeck(rmp,deck);err!=nil{t.Fatal(err)}
 for i:=0;i<6;i++{row:=rmp[24*i:24*(i+1)];if i<4 {if row[20]!=1||row[23]!=1{t.Fatalf("spawn %d not NR_XCOM",i)}}else if row[23]!=0{t.Fatalf("waypoint %d player-spawnable",i)}}
}
func TestCraftDeterministicBytes(t *testing.T){
 a,err:=craftRMP();if err!=nil{t.Fatal(err)}
 b,err:=craftRMP();if err!=nil{t.Fatal(err)}
 if !bytes.Equal(a,b)||!bytes.Equal(craftMAP(),craftMAP()){t.Fatal("unstable craft art source")}
}
func TestCraftInvalidSpawnOrFloorRejected(t *testing.T){
 rmp,err:=craftRMP();if err!=nil{t.Fatal(err)};mp:=craftMAP()
 for _,tc:=range []struct{name string;mutate func([]byte,[]byte)}{
  {"zero player priority",func(r,m []byte){r[23]=0}},
  {"wrong player rank",func(r,m []byte){r[20]=0}},
  {"waypoint gets player priority",func(r,m []byte){r[5*24+23]=1}},
  {"waypoint gets player rank",func(r,m []byte){r[5*24+20]=1}},
  {"blocked deck floor",func(r,m []byte){m[3+4*33]=0}},
  {"wrong map width",func(r,m []byte){m[0]=11}},
  {"bad route offset",func(r,m []byte){r[0]=9}},
 }{t.Run(tc.name,func(t *testing.T){
  r:=bytes.Clone(rmp);m:=bytes.Clone(mp);tc.mutate(r,m)
  if validateCraftDeck(r,m)==nil{t.Fatal("invalid craft source accepted")}
 })}
}
