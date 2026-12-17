package main

import "testing"

// Review-only RED negative against PR #12 HEAD
// 37fce92064c1c329ec1cf936e85b3dc29ff1c78f.
// All links are reciprocal, in bounds, nonzero-length, and graph-connected,
// but nodes 0 and 2 occupy exactly the same physical tile.
// Source graph connectivity is not physical route-node identity.
func TestReviewRejectCoincidentDistinctRouteNodes(t *testing.T) {
    ps := []point{
        {X: 2, Y: 2, Z: 0},
        {X: 7, Y: 2, Z: 0},
        {X: 2, Y: 2, Z: 0},
    }
    es := [][]int{{1}, {0, 2}, {1}}
    if err := validateTopology(ps, es); err == nil {
        t.Fatal("coincident distinct route nodes accepted as unique positions")
    }
}
