#!/usr/bin/env python3
"""Add original geometric collision primitives to the pinned public RDTE fixture.

This prepares source bytes, not native firing/damage or game qualification. The
existing executable, rules, inventory, input commands and effect gates stay fixed.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys

import yaml

INPUTS = {
    'openxcom-sf-rdte': '92f56867c34ccf306b5dc3487ae0ba4b814d6751bc27040eefa5d380095140e8',
    'data/SYNTHETIC/GEODATA/LOFTEMPS.DAT': 'e5a00aa9991ac8a5ee3109844d84a55583bd20572ad3ffcd42792f3c36b183ad',
    'data/SYNTHETIC/TERRAIN/BLANKS.MCD': '79aadef993d6a9f0e74f6b207e9636c8c6077698572bac21473109e729def8f7',
    'user/mods/rdte-synthetic-master/Ruleset/10-synthetic.rul': 'ec99076011815bcf210b54b3f788e4650fab3e3573b70fbe8ff58efd7413c10e',
}
LOFT_PATH = 'data/SYNTHETIC/GEODATA/LOFTEMPS.DAT'
MCD_PATH = 'data/SYNTHETIC/TERRAIN/BLANKS.MCD'
RULE_PATH = 'user/mods/rdte-synthetic-master/Ruleset/10-synthetic.rul'


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def unique_rule(rules, section, key, value):
    entries = rules.get(section, [])
    found = [r for r in entries if isinstance(r, dict) and r.get(key) == value]
    if len(found) != 1:
        raise ValueError('missing or duplicate original ' + section + ' mapping')
    return found[0]


def collision_bytes(original_loft, original_mcd, rules):
    if len(original_loft) != 64 * 32 or any(original_loft):
        raise ValueError('expected pinned empty 64-template LOFT baseline')
    if sha256(original_mcd) != INPUTS[MCD_PATH]:
        raise ValueError('unexpected original two-record terrain MCD')
    armor = unique_rule(rules, 'armors', 'type', 'STR_SF_SURVEY_ARMOR')
    if armor.get('loftempsSet') != [3] or armor.get('size', 1) != 1:
        raise ValueError('original unit armor must select one-tile LOFT template 3')
    for section, name in [('soldiers', 'STR_SF_SURVEYOR'), ('units', 'STR_SF_PROBE')]:
        rule = unique_rule(rules, section, 'type', name)
        if rule.get('armor') != 'STR_SF_SURVEY_ARMOR':
            raise ValueError('original actor armor mapping changed')

    # Independently authored primitives, no game-derived collision data:
    # index 0 stays empty; index 1 is a full 16x16 floor plane; index 3 is
    # an 8x8 centered unit cross-section. Engine unit height supplies Z extent.
    loft = bytearray(original_loft)
    loft[32:64] = struct.pack('<16H', *([0xffff] * 16))
    loft[96:128] = struct.pack('<16H', *([0] * 4 + [0x0ff0] * 8 + [0] * 4))
    mcd = bytearray(original_mcd)
    # Packed MCD: 8 sprite indices, then 12 LOFT indices (one per 2 Z voxels).
    # Only navigable floor record 1 gets a 2-voxel slab; blank record 0 and
    # the remaining 11 slices stay empty. Movement/art/armor bytes unchanged.
    mcd[62 + 8] = 1
    return bytes(loft), bytes(mcd)


def plain_input(root, relative):
    path = root
    for part in Path(relative).parts:
        path = path / part
        if path.is_symlink():
            raise ValueError('symlink in original fixture input')
    if not path.is_file():
        raise ValueError('missing original fixture input: ' + relative)
    data = path.read_bytes()
    if sha256(data) != INPUTS[relative]:
        raise ValueError('pinned original fixture digest mismatch: ' + relative)
    return data


def prepare(package, receipt):
    root, output = Path(package), Path(receipt)
    if root.is_symlink() or not root.is_dir():
        raise ValueError('fixture root must be an owned regular directory')
    if output.exists() or output.is_symlink():
        raise ValueError('collision receipt already exists')
    data = {name: plain_input(root, name) for name in INPUTS}
    rules = yaml.safe_load(data[RULE_PATH])
    loft, mcd = collision_bytes(data[LOFT_PATH], data[MCD_PATH], rules)
    # The workflow stops on any write error; this is an owned build workspace,
    # not an atomic multi-file deployment or a concurrent-filesystem sandbox.
    (root / LOFT_PATH).write_bytes(loft)
    (root / MCD_PATH).write_bytes(mcd)
    result = {
        'schema': 'oxce.original.native-collision-source.v1',
        'inputSha256': INPUTS,
        'outputSha256': {LOFT_PATH: sha256(loft), MCD_PATH: sha256(mcd)},
        'floorRecord': 1, 'floorLoft': 1, 'unitArmorLoft': 3,
        'nativeShotQualified': False, 'nativeDamageQualified': False,
        'signalFrontierQualified': False, 'stockEngineQualified': False,
    }
    with output.open('x', encoding='utf-8') as stream:
        json.dump(result, stream, sort_keys=True, indent=2)
        stream.write('\n')
    return result


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument('package')
    parser.add_argument('receipt')
    args = parser.parse_args(argv)
    try:
        print(json.dumps(prepare(args.package, args.receipt), sort_keys=True))
        return 0
    except (OSError, ValueError, TypeError, yaml.YAMLError) as exc:
        print('NATIVE_COLLISION_FIXTURE_RED: ' + str(exc), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
