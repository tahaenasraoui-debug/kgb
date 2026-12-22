#!/usr/bin/env python3
"""Joins the built player and its license notices into the one file KGB packs games with.

Usage: bundle.py build-folder
Layout: "KGBP", then three 32-bit sizes (arm9, arm7, notices), then those three parts.
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTRY = {"arm9": 0x02000800, "arm7": 0x02380000}  # KGB writes these into every .nds
SOURCE = "https://github.com/tahaenasraoui-debug/kgb/tree/main/ds-player"

folder = sys.argv[1]
parts = []
for cpu, entry in ENTRY.items():
    with open(os.path.join(folder, cpu + ".elf"), "rb") as f:
        if struct.unpack_from("<I", f.read(28), 24)[0] != entry:
            sys.exit(f"{cpu} starts at an unexpected address")
    with open(os.path.join(folder, cpu + ".bin"), "rb") as f:
        parts.append(f.read())

notices = f"""This file contains a Game Boy game and an emulator that plays it.
The licenses below cover the emulator only, not the game.

Emulator source and changes: {SOURCE}
DSi camera code: https://github.com/Epicpkmn11/dsi-camera (Unlicense)
devkitARM startup code: https://github.com/devkitPro/devkitarm-crtls (MPL-2.0, https://mozilla.org/MPL/2.0/)
newlib C library: https://sourceware.org/newlib/COPYING.NEWLIB
"""
for name in ("GameYob", "libnds", "libfat"):
    with open(os.path.join(HERE, "licenses", name + ".txt"), encoding="utf-8") as f:
        notices += f"\n==== {name} ====\n\n{f.read().strip()}\n"
parts.append(notices.encode())
with open(os.path.join(folder, "player.bin"), "wb") as f:
    f.write(b"KGBP" + struct.pack("<3I", *map(len, parts)) + b"".join(parts))
