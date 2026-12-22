#!/usr/bin/env python3
"""Tests the DS player in melonDS: pictures, buttons, sound and saves. Takes about a minute.

Usage: test.py [melonds_libretro.so]
Build with ../build.sh first. Pictures and saves are left in ../build/test.
"""
import os
import shutil
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [os.path.join(os.path.dirname(ROOT), "public"), HERE]
import disk  # noqa: E402
import games  # noqa: E402
import kgb  # noqa: E402

CORE = sys.argv[1] if len(sys.argv) > 1 else "/usr/lib/libretro/melonds_libretro.so"
GCC = os.path.join(os.environ.get("DEVKITARM", "/opt/devkitpro/devkitARM"), "bin/arm-none-eabi-")
WORK = os.path.join(ROOT, "build", "test")
BANK = 0x2000


def other_codes():
    """Codes that make melonDS offer larger save chips, read from its own list.

    Only these tests use them. The files KGB makes always carry its own code.
    """
    data = open(CORE, "rb").read()
    best = []
    for at in range(0, len(data) - 12, 4):
        run = []
        while at + 12 * len(run) + 12 <= len(data):
            code, size, kind = struct.unpack_from("<4sII", data, at + 12 * len(run))
            if not (code.isalnum() and code.isupper() | code.isdigit() and size and size % 65536 == 0 and size <= 1 << 29 and kind <= 10):
                break
            run.append((kind, code))
        if len(run) > 100:
            best = run
            break
    return {kind: code.decode() for kind, code in reversed(best)}


def load_player(folder):
    with open(os.path.join(folder, "player.bin"), "rb") as f:
        return f.read()


def pack(player, game, code=kgb.PLAYER_CODE, chip=0):
    game = bytes(game)
    game = game[:0x104] + kgb.GB_LOGO + game[0x134:]
    assert kgb.runs_on_ds(game)
    return kgb._pack_nds_carrier(game, "Test", code, "K1", 0, "rom.gb", kgb.build_player(player, game, chip))


def write(name, data):
    path = os.path.join(WORK, name)
    with open(path, "wb") as f:
        f.write(data)
    return path


def read(name):
    with open(os.path.join(WORK, name), "rb") as f:
        return f.read()


def start(name, times=1, held=None):
    for _ in range(times):
        command = [sys.executable, os.path.join(HERE, "run_core.py"), CORE, os.path.join(WORK, name + ".nds"), "150", os.path.join(WORK, name + ".png")]
        done = subprocess.run(command + ([str(held)] if held is not None else []), capture_output=True, text=True, timeout=60)
        assert done.returncode == 0, done.stderr[-500:]
    return int(done.stdout.rsplit("loudest", 1)[1].split()[0])


def pixel(name, x, y):
    at = (y * 256 + x) * 3
    return tuple(read(name + ".png.rgb")[at : at + 3])


def warned(name):
    """The bottom screen is white while it is off, and mostly black with a warning on it."""
    return pixel(name, 250, 380) == (0, 0, 0)


def check_banks(save, counters):
    for bank, counter in enumerate(counters):
        at = bank * BANK
        assert (save[at + 16], save[at + 17], save[at + BANK - 1]) == (counter, bank, 0x50 + bank), f"bank {bank} is wrong"


def flashcart(rom, name):
    """Does what a flashcart does: puts its driver into the program's driver slot."""
    rom = bytearray(rom)
    slot = rom.index(b"\xed\xa5\x8d\xbf Chishm\0")
    base = struct.unpack_from("<I", rom, slot + 0x40)[0]
    elf = os.path.join(WORK, name + ".driver.elf")
    subprocess.check_call([GCC + "gcc", "-O2", "-marm", "-march=armv5te", "-ffreestanding", "-nostdlib", "-fno-pic", f"-Wl,-Ttext={base + 0x80:#x}", "-Wl,-e,disk_start", os.path.join(HERE, "flashcart.c"), "-o", elf])
    subprocess.check_call([GCC + "objcopy", "-O", "binary", elf, elf + ".bin"])
    symbols = {line.split()[2]: int(line.split()[0], 16) for line in subprocess.check_output([GCC + "nm", elf], text=True).splitlines()}
    order = ("disk_start", "disk_yes", "disk_read", "disk_write", "disk_yes", "disk_yes")
    rom[slot + 0x10 : slot + 0x20] = b"KGB test disk\0\0\0"
    rom[slot + 0x60 : slot + 0x80] = b"KGBT" + struct.pack("<7I", 0x23, *(symbols[name] for name in order))
    driver = read(name + ".driver.elf.bin")
    rom[slot + 0x80 : slot + 0x80 + len(driver)] = driver
    return rom


def build(name, flag):
    out = os.path.join(WORK, name)
    subprocess.run([os.path.join(ROOT, "build.sh"), out, flag], check=True, capture_output=True)
    return load_player(out)


shutil.rmtree(WORK, ignore_errors=True)
os.makedirs(WORK)
player = load_player(os.path.join(ROOT, "build"))
code = other_codes()
EEPROM_64K, FLASH_256K = code[3], code[5]


def pictures(size, color):
    def test():
        name = f"picture-{size // 1024}{'-color' if color else ''}"
        write(name + ".nds", pack(player, games.picture(size, color)))
        loud = start(name)
        shades = [pixel(name, 48 + 8 * i + 4, 28) for i in range(4)]
        assert len(set(shades)) == 4, f"expected 4 different tiles, got {shades}"
        assert (max(shades[1]) - min(shades[1]) > 100) == color, "wrong kind of color"
        assert loud > 0, "no sound"
        if not color:
            start(name, held=8)
            held = [pixel(name, 48 + 8 * i + 4, 28) for i in range(4)]
            assert held == shades[::-1], "holding A did not invert the picture"

    return test


def chip(name, mapper, ram, banks, game_code, hint=0):
    def test():
        write(name + ".nds", pack(player, games.saves(mapper, ram, banks), game_code, hint))
        start(name, 3)
        check_banks(read(name + ".sav"), [2] * banks)
        assert not warned(name), "warned although the save works"

    return test


def clock(name, moved, hour, minute, day):
    """`moved` is how long the game was closed, in seconds."""

    def test():
        write(name + ".nds", pack(player, games.saves(0x10, 3, 4), EEPROM_64K))
        start(name)
        save = bytearray(read(name + ".sav"))
        last = struct.unpack_from("<q", save, 4 * BANK + 40)[0]
        struct.pack_into("<q", save, 4 * BANK + 40, last - moved)
        write(name + ".sav", save)
        start(name)
        seen = read(name + ".sav")[0x21:0x24]
        assert tuple(seen) == (minute, hour, day), f"the game saw minute, hour, day {tuple(seen)}"

    return test


def too_small():
    write("small-chip.nds", pack(player, games.saves(0x1B, 3, 4)))
    start("small-chip")
    assert warned("small-chip"), "no warning"


def other_cartridge():
    parts = build("other-cartridge", "-DKGB_TEST_OTHER_CARTRIDGE")
    write("other.nds", pack(parts, games.saves(0x1B, 3, 4), EEPROM_64K))
    write("other.sav", b"Z" * 65536)
    start("other")
    assert read("other.sav") == b"Z" * 65536, "another game's save was changed"
    assert warned("other"), "no warning"


def card(name, parts, times, expected, counters, **contents):
    game = games.saves(0x1B, 3, 4)
    write(name + ".nds", flashcart(pack(parts, game, FLASH_256K), name))
    disk.make(os.path.join(WORK, name + ".sav"), **contents)
    start(name, times)
    saves = disk.read(os.path.join(WORK, name + ".sav"))
    if expected is None:
        assert not any(len(data) == 4 * BANK for data in saves.values()) and warned(name), "no warning on a full card"
        return
    assert len(saves) == 1, f"expected one save, found {list(saves)}"
    path, data = next(iter(saves.items()))
    assert path.upper().startswith(expected), f"saved in {path}"
    check_banks(data, counters)


def beside_the_game():
    parts = build("known-path", '-DKGB_TEST_PATH="fat:/games/game.nds"')
    card("card-path", parts, 3, "/GAMES/GAME.SAV", [2] * 4)
    short = bytearray(b"\xff" * BANK)
    short[16] = 41
    card("card-import", parts, 1, "/GAMES/GAME.SAV", [42, 0, 0, 0], save=bytes(short))


tests = {
    "32 KB game draws, plays sound and reads buttons": pictures(0x8000, False),
    "1 MB color game": pictures(0x100000, True),
    "2 MB game": pictures(0x200000, False),
    "8 KB save on the chip KGB's files get": chip("chip-8", 0x1B, 2, 1, kgb.PLAYER_CODE),
    "32 KB save on a larger chip": chip("chip-32", 0x1B, 3, 4, EEPROM_64K),
    "64 KB save with a clock on flash": chip("chip-64", 0x10, 5, 8, FLASH_256K, 3),
    "128 KB save on flash": chip("chip-128", 0x1B, 4, 16, FLASH_256K, 3),
    "clock after 27 h 4 min closed": clock("clock", 97440, 8, 4, 1),
    "clock after the DS clock was set back": clock("clock-back", -90000, 5, 0, 0),
    "warning when the save does not fit": too_small,
    "another game's cartridge is left alone": other_cartridge,
    "SD card save": lambda: card("card-new", player, 3, "/KGBSAVES-", [2] * 4),
    "SD card save beside the game, and importing one": beside_the_game,
    "warning when the SD card is full": lambda: card("card-full", player, 1, None, None, fill=225000),
}


def attempt(item):
    name, test = item
    try:
        test()
        return name, None
    except Exception as error:  # Report every failure, not just the first
        return name, f"{type(error).__name__}: {error}"


failed = 0
with ThreadPoolExecutor(max(2, min(8, (os.cpu_count() or 4) - 2))) as pool:
    for name, error in pool.map(attempt, tests.items()):
        print(("FAIL  " + name + "\n      " + error) if error else "ok    " + name, flush=True)
        failed += bool(error)
print(f"{len(tests) - failed} of {len(tests)} passed")
sys.exit(bool(failed))
