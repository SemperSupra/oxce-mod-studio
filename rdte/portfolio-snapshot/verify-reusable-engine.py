#!/usr/bin/env python3
"""Verify the independently reviewed previous public engine bundle before reuse.
Only the pinned R10 binary/source artifacts are admitted. An unavailable or
changed input returns nonzero so the caller builds fresh; never use stale bytes.
"""
import hashlib
import pathlib
import shutil
import sys
import tarfile
import io

PINS = {
    "stock": (
        "c8ecc5a2647a7120628244005287b7922f6504fbad55ff5bb16b241b9e024971",
        "015971fe888e143bbe0265f66799bc42c042de8424783427510a47e9a61a2c3f",
        "06e62d72acc3573b9dec29c4f1da002a765a63f5a2d66f7ebcd56526cd3f458c",
    ),
    "modlab": (
        "d8ac268b6bd68279194942964db6a30ff2931893e116e01633cab6b25ad43c2f",
        "6b1eec818c6a2215c3c9818d2812c9368ec708a60258488d7d094f35b2a3f34e",
        "43b68915cc7b32e203f642d2b51c57aad0661c223b5b68105204fdc97a90d7f3",
    ),
}
OVERLAY = {
    "src/CMakeLists.txt", "src/Engine/CompileObserver.h",
    "src/Engine/FileMap.cpp", "src/Engine/FileMap.h",
    "src/Engine/Game.cpp", "src/main.cpp",
}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def verify(variant, bundle, overlay):
    expected_bundle, expected_binary, expected_source = PINS[variant]
    raw = bundle.read_bytes()
    if sha(raw) != expected_bundle:
        raise ValueError("unrecognized engine bundle")
    with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
        binary = archive.extractfile("./openxcom").read()
        source = archive.extractfile("./corresponding-source.tar.gz").read()
        provenance = archive.extractfile("./build-provenance.txt").read().decode()
        if sha(binary) != expected_binary or sha(source) != expected_source:
            raise ValueError("unrecognized binary or corresponding source")
        if "public_snapshot=75093cca6036e31bce97f6d33b88e93c68908e4b" not in provenance.splitlines() or "public_upstream=668880bb756852f0734cfe92e438e400080a2f4d" not in provenance.splitlines() or "variant="+variant not in provenance.splitlines():
            raise ValueError("wrong engine provenance")
        if variant == "modlab":
            observed = {p.relative_to(overlay).as_posix() for p in overlay.rglob("*") if p.is_file()}
            if observed != OVERLAY:
                raise ValueError("changed overlay closure")
            with tarfile.open(fileobj=io.BytesIO(source)) as src:
                for path in sorted(OVERLAY):
                    if (overlay/path).read_bytes() != src.extractfile("./"+path).read():
                        raise ValueError("changed overlay: "+path)
        return raw

def main():
    variant, download, overlay, output = sys.argv[1:]
    download, overlay, output = map(pathlib.Path, (download, overlay, output))
    raw = verify(variant, download/"engine-bundle.tar.gz", overlay)
    (output/"engine-bundle.tar.gz").write_bytes(raw)
    (output/"engine-bundle.sha256").write_text(sha(raw)+"  engine-bundle.tar.gz\n")
    evidence = output/"engine-output"
    evidence.mkdir()
    with tarfile.open(fileobj=io.BytesIO(raw)) as a:
        for name in ("build-provenance.txt", "binary-source.sha256", "elf.txt", "ldd.txt", "configure.log", "build.log"):
            (evidence/name).write_bytes(a.extractfile("./"+name).read())
    (evidence/"reuse.txt").write_text("origin_run=46664076411\nverified_previous_engine=true\nnew_compile=false\n")
    print("verified exact previous engine:", variant)

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, tarfile.TarError) as e:
        print("not reusable:", e, file=sys.stderr)
        sys.exit(1)
