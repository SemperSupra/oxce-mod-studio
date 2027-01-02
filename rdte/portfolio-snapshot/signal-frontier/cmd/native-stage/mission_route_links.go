package main

import "fmt"

// checkMissionRouteLinks qualifies only local RMP node references against the
// exact 24-byte record layout in pinned OXCE BattlescapeGenerator::loadRMP.
// Indices 0..250 are LOCAL node IDs. Values 251..254 are inter-block compass
// links, and 255 is unused. A source-shape pass is NOT a connected graph,
// OXCE VFS, tactical pathfinding, native movement, or gameplay qualification.
// In particular, unidirectional links and self-links are allowed here: the
// pinned native loader does not reject either during source parsing.
func checkMissionRouteLinks(route []byte) error {
	if len(route) == 0 || len(route)%24 != 0 {
		return fmt.Errorf("RMP route links require complete nonempty 24-byte records")
	}
	nodes := len(route) / 24
	for node := 0; node < nodes; node++ {
		for slot := 0; slot < 5; slot++ {
			// Native C++: value[4+j*3] is connectID. Adjacent bytes are
			// ancillary fields and are NOT part of the node index.
			target := int(route[node*24+4+3*slot])
			if target <= 250 && target >= nodes {
				return fmt.Errorf("RMP node %d link slot %d refers to absent local node %d (count %d)", node, slot, target, nodes)
			}
		}
	}
	return nil
}
