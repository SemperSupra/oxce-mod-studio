package main

import "fmt"

// checkMissionRouteBounds is a first-order native source shape gate, not
// OXCE's route loader, graph connectivity, spawn or movement qualification.
// Both MAP header and RMP node positions encode Y,X,Z (not X,Y,Z).
func checkMissionRouteBounds(mapData, route []byte) error {
	if len(mapData) < 7 || len(route) == 0 || len(route)%24 != 0 {
		return fmt.Errorf("invalid MAP/RMP source shape")
	}
	heightY, widthX, levels := int(mapData[0]), int(mapData[1]), int(mapData[2])
	if heightY == 0 || widthX == 0 || levels == 0 || 3+4*heightY*widthX*levels != len(mapData) {
		return fmt.Errorf("invalid MAP bounds")
	}
	for i := 0; i < len(route)/24; i++ {
		at := i * 24
		y, x, z := int(route[at]), int(route[at+1]), int(route[at+2])
		if x >= widthX || y >= heightY || z >= levels {
			return fmt.Errorf("RMP node %d outside MAP dimensions: (%d,%d,%d) vs (%d,%d,%d)", i, x, y, z, widthX, heightY, levels)
		}
	}
	// This is still strictly a local-index source canary: no inter-map join,
	// reciprocal-link, unit-spawn, waypoint-reachability, LOS or native proof.
	return checkMissionRouteLinks(route)
}
