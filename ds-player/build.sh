#!/bin/bash
# Builds the DS player: build/player.bin. KGB packs games with a copy in public/ds-player.bin.
# Needs devkitARM, git and python3. Downloads pinned versions of libnds and libfat once.
# Usage: ./build.sh [output folder] [extra compiler flags]
set -euo pipefail
cd "$(dirname "$0")"
OUT=${1:-build}
EXTRA=${2:-}
export DEVKITPRO=${DEVKITPRO:-/opt/devkitpro}
export DEVKITARM=${DEVKITARM:-$DEVKITPRO/devkitARM}
export BIN=$DEVKITARM/bin/arm-none-eabi-
JOBS=$(nproc 2>/dev/null || echo 4)
DEPS=$PWD/.deps
NDS=$DEPS/libnds
FAT=$DEPS/libfat

[ -x "${BIN}gcc" ] || { echo "devkitARM was not found in $DEVKITARM" >&2; exit 1; }

fetch() { # name, tag, commit
  [ "$(git -C "$DEPS/$1" rev-parse HEAD 2>/dev/null)" = "$3" ] && return
  mkdir -p "$DEPS"
  git -c advice.detachedHead=false clone -q --depth 1 -b "$2" "https://github.com/devkitPro/$1" "$DEPS/$1"
  [ "$(git -C "$DEPS/$1" rev-parse HEAD)" = "$3" ] || { echo "$1 $2 is not the expected version" >&2; exit 1; }
}
fetch libnds v1.8.2 7e8902ac2a9ae3a983fa0519b4f7026d04d7d0fd
fetch libfat v1.1.5 fef8efe371e97b5b2281c6a8f6e4ba6c46f7dd12

if [ ! -f "$NDS/lib/libnds9.a" ] || [ ! -f "$NDS/lib/libnds7.a" ]; then
  mkdir -p "$DEPS/bin" "$NDS/lib"
  cp tools/placeholder-gfx.py "$DEPS/bin/grit"
  chmod +x "$DEPS/bin/grit"
  make -s -C "$NDS" include/nds/libversion.h
  for cpu in arm9 arm7; do
    PATH=$DEPS/bin:$DEVKITPRO/tools/bin:$PATH make -s -C "$NDS/$cpu" BUILD=release TOPDIR="$NDS" -j"$JOBS" > "$DEPS/$cpu.log" 2>&1 ||
      { tail -20 "$DEPS/$cpu.log" >&2; exit 1; }
  done
fi
printf '#pragma once\n#define _LIBFAT_STRING "libFAT Release 1.1.5"\n' > "$FAT/include/libfatversion.h"

rm -rf "$OUT/obj9" "$OUT/obj7"
mkdir -p "$OUT/obj9" "$OUT/obj7"
python3 tools/placeholder-gfx.py "-o$OUT/obj9/printerIcon"

export OUT
export ARM9_FLAGS="-O3 -march=armv5te -mtune=arm946e-s -fomit-frame-pointer -ffast-math -ffunction-sections -fdata-sections -w
  -DARM9 -DDS -DNDS -DNO_VIZ -DC_IO_FUNCTIONS -DVERSION_STRING=\"KGB\" -include nds/ndstypes.h
  -I$OUT/obj9 -Iarm9/include -Iinclude -Icommon/include -I$FAT/include -I$NDS/include $EXTRA"
export ARM7_FLAGS="-O2 -mcpu=arm7tdmi -mthumb -mthumb-interwork -fomit-frame-pointer -ffast-math -w -fcommon
  -Wno-implicit-function-declaration -DARM7 -Iarm7/include -Iinclude -I$NDS/include"
compile() {
  case $1 in
    arm7/*) "${BIN}gcc" -std=gnu11 $ARM7_FLAGS -c "$1" -o "$OUT/obj7/$(basename "$1").o" ;;
    *.cpp) "${BIN}g++" $ARM9_FLAGS -fpermissive -fno-rtti -fno-exceptions -c "$1" -o "$OUT/obj9/$(basename "$1").o" ;;
    *.s) "${BIN}gcc" -march=armv5te -c "$1" -o "$OUT/obj9/$(basename "$1").o" ;;
    *) "${BIN}gcc" -std=gnu11 $ARM9_FLAGS -c "$1" -o "$OUT/obj9/$(basename "$1").o" ;;
  esac
}
export -f compile
printf '%s\n' common/*.cpp arm9/source/*.cpp arm9/source/*.c arm7/source/*.c "$FAT"/source/*.c "$OUT/obj9/printerIcon.s" |
  xargs -P "$JOBS" -I{} bash -c 'compile "$1"' _ {}

"${BIN}g++" -specs=ds_arm9.specs -march=armv5te -mtune=arm946e-s "$OUT"/obj9/*.o -L"$NDS/lib" -lnds9 -o "$OUT/arm9.elf"
"${BIN}gcc" -specs=ds_arm7.specs -mthumb -mthumb-interwork "$OUT"/obj7/*.o -L"$NDS/lib" -lnds7 -o "$OUT/arm7.elf"
for cpu in arm9 arm7; do
  # The .twl parts only load on a DSi in DSi mode, which these files do not use.
  "${BIN}objcopy" -R .twl -R .twl.data -R .twl_bss -O binary "$OUT/$cpu.elf" "$OUT/$cpu.bin"
done
python3 tools/bundle.py "$OUT"
echo "Built $OUT/player.bin"
