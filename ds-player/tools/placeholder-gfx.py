#!/usr/bin/env python3
"""Stands in for devkitPro's grit tool, which this build does not need otherwise.

The two images involved (libnds's on-screen keyboard and GameYob's printer icon)
are never shown, so this writes blank graphics with the names the code expects.
"""
import sys

name = next(a[2:] for a in sys.argv if a.startswith("-o"))
base = name.split("/")[-1]
sizes = {"Tiles": 16384, "Map": 4096, "Pal": 512, "Bitmap": 8192}
with open(name + ".s", "w") as f:
    f.write(".section .rodata\n")
    for kind, size in sizes.items():
        f.write(f".align 2\n.global {base}{kind}\n{base}{kind}:\n.space {size}\n")
with open(name + ".h", "w") as f:
    f.write("#pragma once\n")
    for kind, size in sizes.items():
        ctype, width = ("unsigned short", 2) if kind in ("Map", "Pal") else ("unsigned int", 4)
        f.write(f"#define {base}{kind}Len {size}\nextern const {ctype} {base}{kind}[{size // width}];\n")
