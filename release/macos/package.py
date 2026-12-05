"""Build the macOS ZIP with Unix executable bits, even on a Windows host."""

import argparse
import hashlib
import json
import re
import stat
import struct
import tarfile
import zipfile
from pathlib import Path


HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
VERSION = "v24.23.0"
ARCHITECTURES = {"arm64": 0x0100000C, "x64": 0x01000007}
APP_FILES = (
    "package.json",
    "dist/server/index.js",
    "dist/assets/rive.js",
    "dist/assets/rive.wasm",
    "dist/assets/rive_fallback.wasm",
    "dist/assets/credit-card-icon.riv",
    "dist/assets/RiveRuntime-LICENSE.txt",
    "scripts/local-server.mjs",
    "scripts/read-screenshot-paddle.py",
    "scripts/requirements-ocr.txt",
    "drizzle/meta/_journal.json",
)


def runtime_files(downloads, arch, checksums):
    directory = f"node-{VERSION}-darwin-{arch}"
    archive = downloads / (directory + ".tar.xz")
    with archive.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != checksums.get(archive.name):
        raise ValueError(f"Official checksum did not match {archive.name}")
    with tarfile.open(archive, "r:xz") as bundle:
        binary = bundle.extractfile(f"{directory}/bin/node").read()
        license_text = bundle.extractfile(f"{directory}/LICENSE").read()
    if struct.unpack_from("<II", binary) != (0xFEEDFACF, ARCHITECTURES[arch]):
        raise ValueError(f"Unexpected Mach-O architecture in {archive.name}")
    return binary, license_text


def add(zip_file, name, content, executable=False):
    entry = zipfile.ZipInfo(f"Pocket Ledger/{name}")
    entry.create_system = 3
    mode = stat.S_IFREG | (0o755 if executable else 0o644)
    entry.external_attr = mode << 16
    zip_file.writestr(entry, content, compress_type=zipfile.ZIP_DEFLATED)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("downloads", type=Path)
    parser.add_argument("--output", type=Path, default=PROJECT / "Pocket-Ledger-macOS.zip")
    args = parser.parse_args()
    checksums = {}
    for line in (args.downloads / "SHASUMS256.txt").read_text().splitlines():
        digest, name = line.split()
        checksums[name.lstrip("*")] = digest
    journal = json.loads((PROJECT / "drizzle/meta/_journal.json").read_text())
    tags = [entry["tag"] for entry in journal["entries"]]
    if any(not re.fullmatch(r"\d{4}_[a-z_]+", tag) for tag in tags):
        raise ValueError("Unexpected migration name")
    migrations = tuple(f"drizzle/{tag}.sql" for tag in tags)
    runtimes = {arch: runtime_files(args.downloads, arch, checksums) for arch in ARCHITECTURES}

    with zipfile.ZipFile(args.output, "x") as zip_file:
        for name in (*APP_FILES, *migrations):
            add(zip_file, name, (PROJECT / name).read_bytes())
        for name in ("start-local.command", "START HERE.txt", "THIRD-PARTY-NOTICES.txt"):
            data = (HERE / name).read_bytes().replace(b"\r\n", b"\n")
            add(zip_file, name, data, executable=name.endswith(".command"))
        for arch, (binary, license_text) in runtimes.items():
            add(zip_file, f"runtime/{arch}/node", binary, executable=True)
            if arch == "arm64":
                add(zip_file, "runtime/Node-LICENSE.txt", license_text)
    print(args.output)


if __name__ == "__main__":
    main()
