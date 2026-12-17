package main

import "testing"

// Source-level visual discipline: tile bevels are deliberately matte earth,
// not a high-contrast, unrelated blue-gray band around every floor diamond.
// This is not an OXCE native terrain or palette qualification.
func TestMatteEarthFloorBevelPreservesFloorMaterialFamily(t *testing.T) {
    floor := roomArtFrame(1)
    opaque, edge, blueGray := 0, 0, 0
    for y := 0; y < roomH; y++ {
        for x := 0; x < roomW; x++ {
            if !roomDiamond(x,y) { continue }
            v := floor[y*roomW+x]
            if v == 0 { t.Fatalf("diamond has transparent pixel (%d,%d)",x,y) }
            opaque++
            if roomAbs(x-16)+2*roomAbs(y-23)>=13 {
                if x%10==0 && y%7==0 { continue } // purposeful steel rivet
                if x==16 && y>=13 && y<=25 { continue } // bronze center join
                edge++
                if v>>4 != 8 { blueGray++ }
            }
        }
    }
    if opaque < 180 || edge < 35 { t.Fatalf("floor extent too small: opaque=%d edge=%d",opaque,edge) }
    if blueGray > 0 { t.Fatalf("%d/%d perimeter bevel pixels use non-sand hue family",blueGray,edge) }
}

// 3x3 synthetic iso tile footprint verifies no enclosed transparency holes in
// the repeated floor footprint. A single deliberately damaged central source
// pixel MUST be caught. This is independent 2D source math, not engine draw.
func holesInRepeatedFloor(f roomTile) int {
    const W,H=128,96
    occupied:=[W*H]bool{}
    for yy:=0;yy<3;yy++ { for xx:=0;xx<3;xx++ {
        atX:=48+(xx-yy)*16-16
        atY:=12+(xx+yy)*8-23
        for y:=0;y<40;y++ { for x:=0;x<32;x++ {
            if f[y*32+x] == 0 {continue}
            xx2,yy2:=atX+x,atY+y
            if xx2>=0&&xx2<W&&yy2>=0&&yy2<H {occupied[yy2*W+xx2]=true}
        }}
    }}
    visited:=[W*H]bool{}
    queue:=make([]int,0,W*H)
    add:=func(x,y int){if x<0||y<0||x>=W||y>=H{return};k:=y*W+x;if occupied[k]||visited[k]{return};visited[k]=true;queue=append(queue,k)}
    for x:=0;x<W;x++ {add(x,0);add(x,H-1)}
    for y:=0;y<H;y++ {add(0,y);add(W-1,y)}
    for i:=0;i<len(queue);i++ {k:=queue[i];x,y:=k%W,k/W;add(x+1,y);add(x-1,y);add(x,y+1);add(x,y-1)}
    holes:=0
    for k:=range occupied {if !occupied[k]&&!visited[k] {holes++}}
    return holes
}
func TestRepeatedFloorNoEnclosedTransparencyPinholes(t *testing.T) {
    floor:=roomArtFrame(1)
    if h:=holesInRepeatedFloor(floor);h!=0 {t.Fatalf("repeated floor has %d enclosed holes",h)}
    damaged:=floor
    for y:=19;y<=27;y++ {for x:=12;x<=20;x++ {damaged[y*32+x]=0}}
    if h:=holesInRepeatedFloor(damaged);h==0 {t.Fatal("damaged repeated floor was not detected")}
}
