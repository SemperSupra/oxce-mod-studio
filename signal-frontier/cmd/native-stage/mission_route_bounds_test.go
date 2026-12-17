package main

import ("testing"; "strings")

func g0RouteTestMap() []byte {
	b := make([]byte, 3+10*10*4)
	b[0], b[1], b[2] = 10, 10, 1
	return b
}
func g0RouteTestRMP() []byte {
	// Native 24-byte record with Y, X, Z and five unused links.
	b := make([]byte, 24)
	b[0], b[1], b[2] = 3, 6, 0
	for i := 0; i < 5; i++ {
		b[4+3*i] = 255
	}
	return b
}
func TestValidProjectedRoomAndCraftNodeDimensions(t *testing.T) {
	if err := checkMissionRouteBounds(g0RouteTestMap(), g0RouteTestRMP()); err != nil {
		t.Fatal(err)
	}
}
func TestRejectRMPOutOfBoundsY(t *testing.T) {
	a := g0RouteTestRMP()
	a[0] = 11
	if err := checkMissionRouteBounds(g0RouteTestMap(), a); err == nil {
		t.Fatal("out of bounds Y passed")
	}
}
func TestRejectRMPOutOfBoundsX(t *testing.T) {
	a := g0RouteTestRMP()
	a[1] = 250
	if err := checkMissionRouteBounds(g0RouteTestMap(), a); err == nil {
		t.Fatal("out of bounds X passed")
	}
}
func TestRejectRMPOutOfBoundsZ(t *testing.T) {
	a := g0RouteTestRMP()
	a[2] = 1
	if err := checkMissionRouteBounds(g0RouteTestMap(), a); err == nil {
		t.Fatal("out of bounds Z passed")
	}
}
func TestRejectInvalidMapDimensions(t *testing.T) {
	a := g0RouteTestMap()
	a[0] = 0
	if err := checkMissionRouteBounds(a, g0RouteTestRMP()); err == nil {
		t.Fatal("zero MAP size passed")
	}
}
func TestRejectTruncatedRoute(t *testing.T) {
	if err := checkMissionRouteBounds(g0RouteTestMap(), g0RouteTestRMP()[:23]); err == nil {
		t.Fatal("truncated route passed")
	}
}

func TestMissionResourceClosureRejectOutOfBoundsNamedRoute(t *testing.T) {
 for _,routeName:=range []string{"SF_ROOM10","SFREL00"} {
  t.Run(routeName,func(t *testing.T){
   files:=missionAssetFixture()
   key:="data/SF_ORIGINAL/ROUTES/"+routeName+".RMP"
   route:=append([]byte(nil),files[key]...)
   route[0]=250
   files[key]=route
   issues:=inspectMissionResourceClosure(files)
   if !strings.Contains(strings.Join(issues,";"),"bad_original_route_bounds: "+key) {
    t.Fatalf("route %s outside named MAP was admitted: %v",routeName,issues)
   }
  })
 }
}
