#!/usr/bin/env python3
"""Compile unchanged stock loader slices against synthetic layout controls."""

import hashlib
import itertools
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile


FILES = {
    "src/Engine/SurfaceSet.cpp": "c7cd049fefbec740f4db012c0833810bff2c058d",
    "src/Battlescape/BattlescapeGenerator.cpp": "1951ba749e09ae276ef76f1e3e93ce2fc25accf1",
}


def source(root, name):
    data = (root / name).read_bytes()
    actual = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    if actual != FILES[name]:
        raise ValueError(f"mismatched stock blob for {name}: {actual}")
    return data.decode()


def compile_probe(upstream, tmp):
    surface, generator = (source(upstream, name) for name in FILES)
    start = surface.index("void SurfaceSet::loadPck(")
    end = surface.index("\n}\n", start) + len("\n}\n")
    start_map = generator.index("int BattlescapeGenerator::loadMAP(")
    header = generator.index("\tmapFile->read((char*)&size, sizeof(size));", start_map)
    after_header = generator.index("\n\tstd::ostringstream ss;", header)
    tiles = generator.index("\twhile (mapFile->read((char*)&value, sizeof(value)))", after_header)
    after_tiles = generator.index("\t// Add the craft offset", tiles)
    (tmp / "stock-pck.inc").write_text(surface[start:end], encoding="utf-8")
    (tmp / "stock-map-header.inc").write_text(generator[header:after_header], encoding="utf-8")
    (tmp / "stock-map-tiles.inc").write_text(generator[tiles:after_tiles], encoding="utf-8")
    exe = tmp / "probe"
    subprocess.run(
        ["c++", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", str(tmp),
         str(Path(__file__).with_suffix(".cpp")), "-o", str(exe)], check=True,
    )
    return exe


def pck_controls(exe, tmp):
    streams = [
        bytes((1, 254, 3, 7, 8, 255)),
        bytes((0, 9, 254, 32, 12, 255)),
        bytes((2, 31, 255)),
    ]
    expected = []
    for known in ({35: 7, 36: 8}, {0: 9, 33: 12}, {64: 31}):
        frame = bytearray(32 * 40)
        for pixel, color in known.items():
            frame[pixel] = color
        expected.append(bytes(frame))
    offsets = list(itertools.accumulate([0, *(len(frame) for frame in streams[:-1])]))
    pck = tmp / "synthetic.PCK"
    pck.write_bytes(b"".join(streams))
    for width, fmt in ((16, "H"), (32, "I")):
        tab = tmp / f"synthetic-{width}.TAB"
        tab.write_bytes(struct.pack("<" + fmt * len(offsets), *offsets))
        observed = subprocess.check_output([exe, "pck", pck, tab])
        if observed != b"".join(expected):
            raise ValueError(f"TAB{width}: exact frame pixels differ")
    if subprocess.check_output([exe, "pck", pck, ""]) != expected[0]:
        raise ValueError("PCK without TAB: expected exactly the first frame")


def map_control(exe, tmp):
    path = tmp / "synthetic.MAP"
    records = [(floor, 21, 31, 41) if floor % 2 else (floor, 0, 0, 0)
               for floor in range(1, 13)]
    path.write_bytes(bytes((2, 3, 2)) + bytes(itertools.chain.from_iterable(records)))
    output = subprocess.check_output([exe, "map", path], text=True)
    observed = [tuple(map(int, row.split(","))) for row in output.splitlines()]
    expected = []
    for layer, row, col in itertools.product(range(2), range(2), range(3)):
        parts = records[layer * 6 + row * 3 + col]
        expected.append((col + 4, row + 7, 2 - layer, *parts, int(layer == 0)))
    if observed != sorted(expected):
        raise ValueError("MAP tile order, part identities or floor visibility differ")


def main(argv):
    with tempfile.TemporaryDirectory() as work:
        tmp = Path(work)
        exe = compile_probe(Path(argv[1]), tmp)
        pck_controls(exe, tmp)
        map_control(exe, tmp)
    print(json.dumps({
        "grade": "STOCK_LOADER_SLICES_WITH_SYNTHETIC_DATA",
        "stock_blobs": FILES,
        "PCK_TAB16": "3 exact 32x40 frames",
        "PCK_TAB32": "3 exact 32x40 frames",
        "PCK_no_TAB": "1 exact 32x40 frame",
        "MAP": "12 exact tile records across 3 columns, 2 rows and 2 descending levels",
    }, indent=2))


if __name__ == "__main__":
    main(sys.argv)
