"""Runs a .nds file in the melonDS libretro core without a window.

Usage: run_core.py core.so game.nds frames picture.png [held button id]
"""
import ctypes as C
import os
import struct
import sys
import time
import zlib

core_path, rom, frames, picture = sys.argv[1], os.path.abspath(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
held = int(sys.argv[5]) if len(sys.argv) > 5 else None
core = C.CDLL(core_path)
folder = os.path.dirname(rom).encode()
options = {b"melonds_boot_directly": b"enabled", b"melonds_console_mode": b"DS", b"melonds_jit_enable": b"disabled", b"melonds_touch_mode": b"disabled"}
last, loudest = None, 0


class Variable(C.Structure):
    _fields_ = [("key", C.c_char_p), ("value", C.c_char_p)]


class Game(C.Structure):
    _fields_ = [("path", C.c_char_p), ("data", C.c_void_p), ("size", C.c_size_t), ("meta", C.c_char_p)]


@C.CFUNCTYPE(C.c_bool, C.c_uint, C.c_void_p)
def environment(command, data):
    command &= 0xFFFF
    if command == 10:  # Pixel format: only 32-bit is handled below
        return C.cast(data, C.POINTER(C.c_int))[0] == 1
    if command in (9, 30, 31):
        C.cast(data, C.POINTER(C.c_char_p))[0] = folder
        return True
    if command == 15:
        variable = C.cast(data, C.POINTER(Variable))[0]
        if variable.key in options:
            C.cast(data, C.POINTER(Variable))[0].value = options[variable.key]
            return True
    if command == 17:
        C.cast(data, C.POINTER(C.c_bool))[0] = False
        return True
    return False


@C.CFUNCTYPE(None, C.c_void_p, C.c_uint, C.c_uint, C.c_size_t)
def video(data, width, height, pitch):
    global last
    if data:
        last = (C.string_at(data, pitch * height), width, height, pitch)


@C.CFUNCTYPE(None, C.c_int16, C.c_int16)
def sample(_left, _right):
    pass


@C.CFUNCTYPE(C.c_size_t, C.POINTER(C.c_int16), C.c_size_t)
def samples(data, count):
    global loudest
    loudest = max([loudest] + [abs(data[i]) for i in range(0, count * 2, 16)])
    return count


@C.CFUNCTYPE(None)
def poll():
    pass


@C.CFUNCTYPE(C.c_int16, C.c_uint, C.c_uint, C.c_uint, C.c_uint)
def button(_port, device, _index, number):
    return int(device == 1 and number == held)


for name, callback in (("environment", environment), ("video_refresh", video), ("audio_sample", sample), ("audio_sample_batch", samples), ("input_poll", poll), ("input_state", button)):
    getattr(core, "retro_set_" + name)(callback)
core.retro_init()
with open(rom, "rb") as f:
    data = f.read()
buffer = C.create_string_buffer(data, len(data))
core.retro_load_game.restype = C.c_bool
if not core.retro_load_game(C.byref(Game(rom.encode(), C.cast(buffer, C.c_void_p), len(data), None))):
    sys.exit("melonDS did not accept the file")
for _ in range(frames):
    core.retro_run()
# melonDS writes its save file about a second after the last change, in real time.
for _ in range(3):
    time.sleep(1.1)
    core.retro_run()

pixels, width, height, pitch = last
rows = b""
for y in range(height):
    row = pixels[y * pitch : y * pitch + width * 4]
    rgb = bytearray(width * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = row[2::4], row[1::4], row[0::4]
    rows += b"\0" + rgb


def chunk(kind, body):
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


with open(picture, "wb") as f:
    f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))
with open(picture + ".rgb", "wb") as f:
    f.write(b"".join(rows[y * (width * 3 + 1) + 1 : (y + 1) * (width * 3 + 1)] for y in range(height)))
core.retro_unload_game()
core.retro_deinit()
print("loudest", loudest)
