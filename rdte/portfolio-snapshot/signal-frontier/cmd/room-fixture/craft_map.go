package main

// Original, source-only Signal Frontier responder craft deck. Stock OXCE
// places craft map blocks and loads craft RMP segments independently from the
// relay terrain. Player placement requests NR_XCOM=1 and priority>0.
import (
    "errors"
    "fmt"
)

var craftPoints=[]point{
    {3,3,0}, {6,3,0}, {6,6,0}, {3,6,0},
    {4,8,0}, {5,8,0},
}
var craftLinks=[][]int{
    {1,3,4}, {0,2,5}, {1,3,5}, {0,2,4},
    {0,3,5}, {1,2,4},
}

func craftMAP() []byte {
    // All-floor original MCD index 1 is a deliberately simple open deck.
    // There is no Q3 artistic or Q4 native claim for this prototype.
    return generateMAP()
}

func craftRMP() ([]byte,error) {
    if err:=validateTopology(craftPoints,craftLinks);err!=nil{return nil,err}
    out,err:=generateRMP(craftPoints,craftLinks)
    if err!=nil{return nil,err}
    for i:=range craftPoints {
        row:=out[i*24:(i+1)*24]
        if i<4 {
            row[20]=1 // NR_XCOM
            row[21]=0
            row[23]=1 // priority >0 required for stock spawning
        } else {
            row[20]=0
            row[21]=1 // AI waypoint, not player spawn
            row[23]=0
        }
    }
    if err:=validateCraftDeck(out,craftMAP());err!=nil{return nil,err}
    return out,nil
}

func validateCraftDeck(route,deck []byte)error{
    if len(deck)!=3+10*10*4||deck[0]!=10||deck[1]!=10||deck[2]!=1{return errors.New("craft MAP must be 10x10x1")}
    for tile:=0;tile<100;tile++ {at:=deck[3+tile*4:3+(tile+1)*4];if at[0]!=1||at[1]!=0||at[2]!=0||at[3]!=0 {return fmt.Errorf("craft walkable floor blocked at tile %d",tile)}}
    if len(route)!=24*len(craftPoints){return errors.New("craft route record count mismatch")}
    seen:=map[point]bool{}
    for i,p:=range craftPoints {
        row:=route[i*24:(i+1)*24]
        if row[0]!=byte(p.Y)||row[1]!=byte(p.X)||row[2]!=byte(height-1-p.Z){return fmt.Errorf("craft node %d position mismatch",i)}
        if seen[p]{return fmt.Errorf("duplicate craft node %d",i)}
        seen[p]=true
        if i<4 {
            if row[20]!=1||row[23]==0{return fmt.Errorf("craft soldier spawn %d invalid NR_XCOM/priority",i)}
        }else if row[20]!=0||row[23]!=0||row[21]==0 {return fmt.Errorf("craft waypoint %d can accidentally spawn a player",i)}
    }
    return nil
}
