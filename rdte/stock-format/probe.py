#!/usr/bin/env python3
"""Compile unchanged stock loader slices against synthetic layout controls."""

import hashlib
import itertools
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile


FILES = {
    "src/Engine/SurfaceSet.cpp": "c7cd049fefbec740f4db012c0833810bff2c058d",
    "src/Battlescape/BattlescapeGenerator.cpp": "1951ba749e09ae276ef76f1e3e93ce2fc25accf1",
    "src/Engine/Surface.cpp": "e2a62e9f13fc59f05b6008d2af00546ec00db8cb",
    "src/Mod/Mod.cpp": "39e407ac991fecf0a2178c758664b1ac725d7f64",
    "src/Mod/MapDataSet.cpp": "d02fd01e4e3e2c78f8eae574939a9d810d6d02bf",
}


def source(root, name):
    data = (root / name).read_bytes()
    actual = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    if actual != FILES[name]:
        raise ValueError(f"mismatched stock blob for {name}: {actual}")
    return data.decode()


def function(text, signature):
    start = text.index(signature)
    end = text.index("\n}\n", start) + len("\n}\n")
    return text[start:end]


def compile_probe(surfaces, generator, surface, terrain, tmp):
    start_map = generator.index("int BattlescapeGenerator::loadMAP(")
    header = generator.index("\tmapFile->read((char*)&size, sizeof(size));", start_map)
    after_header = generator.index("\n\tstd::ostringstream ss;", header)
    tiles = generator.index("\twhile (mapFile->read((char*)&value, sizeof(value)))", after_header)
    after_tiles = generator.index("\t// Add the craft offset", tiles)
    (tmp / "stock-pck.inc").write_text(function(surfaces, "void SurfaceSet::loadPck("), encoding="utf-8")
    scr = function(surface, "void Surface::loadRaw(const std::vector<char>")
    scr += function(surface, "void Surface::loadScr(")
    (tmp / "stock-scr.inc").write_text(scr, encoding="utf-8")
    (tmp / "stock-map-header.inc").write_text(generator[header:after_header], encoding="utf-8")
    (tmp / "stock-map-tiles.inc").write_text(generator[tiles:after_tiles], encoding="utf-8")
    (tmp / "stock-rmp.inc").write_text(function(generator, "void BattlescapeGenerator::loadRMP("),
                                       encoding="utf-8")
    record = terrain.index("#pragma pack(push, 1)")
    end_record = terrain.index("\n", terrain.index("#pragma pack(pop)", record))
    (tmp / "stock-mcd.inc").write_text(terrain[record:end_record] + "\n", encoding="utf-8")
    exe = tmp / "probe"
    subprocess.run(
        ["c++", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", str(tmp),
         str(Path(__file__).with_suffix(".cpp")), "-o", str(exe)], check=True,
    )
    return exe


def pck_controls(exe, tmp, height):
    streams = [
        bytes((1, 254, 3, 7, 8, 255)),
        bytes((0, 9, 254, 32, 12, 255)),
        bytes((2, 31, 255)),
    ]
    expected = []
    for known in ({35: 7, 36: 8}, {0: 9, 33: 12}, {64: 31}):
        frame = bytearray(32 * height)
        for pixel, color in known.items():
            frame[pixel] = color
        expected.append(bytes(frame))
    offsets = list(itertools.accumulate([0, *(len(frame) for frame in streams[:-1])]))
    pck = tmp / "synthetic.PCK"
    pck.write_bytes(b"".join(streams))
    for width, fmt in ((16, "H"), (32, "I")):
        tab = tmp / f"synthetic-{width}.TAB"
        tab.write_bytes(struct.pack("<" + fmt * len(offsets), *offsets))
        observed = subprocess.check_output([exe, "pck", pck, tab, str(height)])
        if observed != b"".join(expected):
            raise ValueError(f"TAB{width}: exact frame pixels differ")
    if subprocess.check_output([exe, "pck", pck, "", str(height)]) != expected[0]:
        raise ValueError("PCK without TAB: expected exactly the first frame")


def resource_layouts(mod, terrain):
    unit_sizes = re.search(
        r'if \(fname != "BIGOBS\.PCK"\)\s+_sets\[fname\] = new SurfaceSet\((\d+), (\d+)\);'
        r'\s+else\s+_sets\[fname\] = new SurfaceSet\((\d+), (\d+)\);',
        mod,
    )
    scr_size = re.search(
        r'_surfaces\[fname\] = new Surface\((\d+), (\d+)\);'
        r'\s+_surfaces\[fname\]->loadScr\("GEOGRAPH/" \+ fname\);',
        mod,
    )
    terrain_size = re.search(r'_surfaceSet = new SurfaceSet\((\d+), (\d+)\);', terrain)
    if not (unit_sizes and scr_size and terrain_size):
        raise ValueError("stock resource construction no longer matches the probe")
    unit_width, unit_height, bigobs_width, bigobs_height = map(int, unit_sizes.groups())
    return {
        "UNITS": [unit_width, unit_height],
        "BIGOBS": [bigobs_width, bigobs_height],
        "TERRAIN": list(map(int, terrain_size.groups())),
        "GEOGRAPH_SCR": list(map(int, scr_size.groups())),
    }


def scr_control(exe, tmp, size):
    width, height = size
    expected = bytes((x * 3 + y * 7) % 256 for y in range(height) for x in range(width))
    path = tmp / "synthetic.SCR"
    path.write_bytes(expected)
    if subprocess.check_output([exe, "scr", path, str(width), str(height)]) != expected:
        raise ValueError("SCR palette indices differ")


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


def route_control(exe, tmp):
    def record(position, links, properties):
        node = bytearray(24)
        x, y, z = position
        node[:3] = bytes((y, x, z))
        node[4:19:3] = bytes(links)
        node[19:] = bytes(properties)
        return node

    folder = tmp / "ROUTES"
    folder.mkdir()
    (folder / "synthetic.RMP").write_bytes(b"".join((
        record((2, 1, 0), (1, 2, 254, 253, 255), (1, 2, 3, 4, 5)),
        record((0, 0, 1), (0, 252, 251, 255, 255), (6, 7, 8, 9, 10)),
        record((3, 1, 0), (255,) * 5, (0,) * 5),
    )))
    output = subprocess.check_output([exe, "rmp"], cwd=tmp, text=True, stderr=subprocess.PIPE)
    expected = [
        "1,6,8,2,23,1,2,3,4,5,2,-1,-2,-3,-1",
        "2,4,7,1,23,6,7,8,9,10,1,-4,-5,-1,-1",
        "3,dummy",
    ]
    if output.splitlines() != expected:
        raise ValueError("RMP offsets, sentinel links or culled-node handling differ")


def terrain_control(exe, tmp):
    raw = bytearray(62)
    raw[:8] = bytes(range(11, 19))
    raw[8:20] = bytes(range(31, 43))
    struct.pack_into("<H", raw, 20, 0x1234)
    raw[39], raw[48], raw[53] = 9, 252, 3
    path = tmp / "synthetic.MCD"
    path.write_bytes(raw + bytes(62))
    output = subprocess.check_output([exe, "mcd", path], text=True)
    if output.splitlines() != ["62,11,18,31,42,4660,9,-4,3", "62,0,0,0,0,0,0,0,0"]:
        raise ValueError("MCD packed size, offsets, byte order or signed level differ")


def main(argv):
    surfaces, generator, surface, mod, terrain = (source(Path(argv[1]), name) for name in FILES)
    layouts = resource_layouts(mod, terrain)
    if layouts != {"UNITS": [32, 40], "BIGOBS": [32, 48], "TERRAIN": [32, 40],
                   "GEOGRAPH_SCR": [320, 200]}:
        raise ValueError("stock resource dimensions differ from the expected layouts")
    with tempfile.TemporaryDirectory() as work:
        tmp = Path(work)
        exe = compile_probe(surfaces, generator, surface, terrain, tmp)
        for height in (40, 48):
            pck_controls(exe, tmp, height)
        scr_control(exe, tmp, layouts["GEOGRAPH_SCR"])
        map_control(exe, tmp)
        route_control(exe, tmp)
        terrain_control(exe, tmp)
    print(json.dumps({
        "grade": "STOCK_LOADER_SLICES_WITH_SYNTHETIC_DATA",
        "stock_blobs": FILES,
        "stock_resource_dimensions": layouts,
        "PCK_TAB16": "3 exact frames each at heights 40 and 48",
        "PCK_TAB32": "3 exact frames each at heights 40 and 48",
        "PCK_no_TAB": "1 exact frame each at heights 40 and 48",
        "SCR": "64000 exact palette indices sent to the raw surface adapter",
        "MAP": "12 exact tile records across 3 columns, 2 rows and 2 descending levels",
        "RMP": "2 composed route nodes, 1 culled node, and stock sentinel links",
        "MCD": "2 records with exact packed size, frame and LOFT indices, and signed terrain level",
    }, indent=2))


if __name__ == "__main__":
    main(sys.argv)
