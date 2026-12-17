package main

import "testing"

// Necessary SOURCE-ONLY predicates derived from stock OXCE loadRMP/
// SavedBattleGame::getSpawnNode. Does not demonstrate native placement.
func normalSpawnEligible(record []byte, wantedRank byte) bool {
 return len(record)==24 && record[20]==wantedRank && record[23]>0
}

func TestRMPNormalSpawnPriorities(t *testing.T) {
 b,err:=generateRMP(points,links)
 if err!=nil {t.Fatal(err)}
 if len(b)!=len(points)*24 {t.Fatalf("records: %d",len(b))}
 for i:=0;i<len(points);i++ {
  r:=b[i*24:(i+1)*24]
  want:=byte(0)
  if i==0 || i==3 {want=1}
  wantWeight:=byte(0)
  if i<4 {wantWeight=1}
  if r[20]!=want || r[23]!=wantWeight {
   t.Fatalf("node %d rank=%d priority=%d, want rank=%d priority=%d",i,r[20],r[23],want,wantWeight)
  }
  if i<4 && !normalSpawnEligible(r,want) {t.Fatalf("spawn node %d ineligible",i)}
  if i>=4 && (normalSpawnEligible(r,0)||normalSpawnEligible(r,1)) {t.Fatalf("patrol-only node %d can spawn",i)}
  if normalSpawnEligible(r,1-want) {t.Fatalf("node %d accepted wrong rank",i)}
  zero:=append([]byte(nil),r...);zero[23]=0
  if normalSpawnEligible(zero,want) {t.Fatalf("node %d accepted zero priority",i)}
 }
}

func TestNormalSpawnEligibilityRejectsInvalidRecords(t *testing.T) {
 if normalSpawnEligible(nil,1) {t.Fatal("nil accepted")}
 if normalSpawnEligible(make([]byte,23),1) {t.Fatal("truncated accepted")}
 b:=make([]byte,24);b[20]=1;b[23]=1
 if !normalSpawnEligible(b,1) {t.Fatal("positive control rejected")}
 b[23]=0
 if normalSpawnEligible(b,1) {t.Fatal("zero priority accepted")}
}


// Necessary predicate from stock SavedBattleGame::getPatrolNode.
// Source-only: does not establish AI movement or tactical behavior.
func nonScoutPatrolCandidate(record []byte) bool {
 return len(record)==24 && (record[21]>0 || record[20]>0)
}

func TestRMPNonScoutPatrolDestinationEligibility(t *testing.T) {
 raw,err:=generateRMP(points,links);if err!=nil{t.Fatal(err)}
 for i:=0;i<len(points);i++{
  rec:=raw[i*24:(i+1)*24]
  if !nonScoutPatrolCandidate(rec){t.Fatalf("node %d excluded from non-scout patrol",i)}
  if rec[20]==0{
   if rec[21]!=1{t.Fatalf("rank-0 patrol desirability %d, want 1",rec[21])}
   zero:=append([]byte(nil),rec...);zero[21]=0
   if nonScoutPatrolCandidate(zero){t.Fatalf("rank-0 node %d admitted without desirability",i)}
  }
 }
}

// A bounded necessary engine-predicate model: stock non-scout patrol skips
// ID zero, requires rank/flags, and rejects occupied destinations. Not native AI.
func hasVacantNonScoutPatrolDestination(raw []byte, from int, occupied map[int]bool) bool {
 if from<0 || from>=len(raw)/24{return false}
 node:=raw[from*24:(from+1)*24]
 for j:=0;j<5;j++{
  candidate:=int(node[4+3*j])
  if candidate<1||candidate>=len(raw)/24||occupied[candidate]{continue}
  target:=raw[candidate*24:(candidate+1)*24]
  if target[20]>0||target[21]>0{return true}
 }
 return false
}

func TestRMPPatrolStillMovesWhenAllSpawnAnchorsOccupied(t *testing.T){
 raw,err:=generateRMP(points,links);if err!=nil{t.Fatal(err)}
 occupied:=map[int]bool{0:true,1:true,2:true,3:true}
 for _,hostile:=range []int{1,2}{
  if !hasVacantNonScoutPatrolDestination(raw,hostile,occupied){t.Fatalf("hostile node %d has no unoccupied non-scout patrol destination",hostile)}
 }
 // Negative: all fallback patrol-only nodes are occupied or removed.
 occupied[4]=true;occupied[5]=true
 for _,hostile:=range []int{1,2}{
  if hasVacantNonScoutPatrolDestination(raw,hostile,occupied){t.Fatalf("hostile %d accepted fully occupied patrol graph",hostile)}
 }
 for _,patrol:=range []int{4,5}{
  r:=raw[patrol*24:(patrol+1)*24]
  if r[23]!=0 || r[21]==0 || r[20]!=0{t.Fatalf("patrol-only node %d has wrong role",patrol)}
 }
}
