#!/usr/bin/env python3
"""KGB - Kernel GBA Boy.

Extract bit-perfect .gba, .gb, and .gbc ROMs from Nintendo 3DS Virtual Console
.cia/.cxi files, inspect or extract Nintendo DS (.nds) ROMs, or pack handheld
ROMs into DS title-card carriers. Python 3 stdlib only.

  kgb.py game.cia [more...] [-o DIR] [--trim-ff] [--pack-nds]
  kgb.py cart.nds [-o DIR] [--extract-all]
  kgb.py rom.gba --pack-nds [-o DIR]
  kgb.py --synth sample.cia
  kgb.py --self-test
"""

from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys
import zlib
from pathlib import Path

GBA_LOGO_16 = bytes(
    [0x24, 0xFF, 0xAE, 0x51, 0x69, 0x9A, 0xA2, 0x21, 0x3D, 0x84, 0x82, 0x0A, 0x84, 0xE4, 0x09, 0xAD]
)
GB_LOGO = bytes(
    [
        0xCE, 0xED, 0x66, 0x66, 0xCC, 0x0D, 0x00, 0x0B, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0C, 0x00, 0x0D,
        0x00, 0x08, 0x11, 0x1F, 0x88, 0x89, 0x00, 0x0E, 0xDC, 0xCC, 0x6E, 0xE6, 0xDD, 0xDD, 0xD9, 0x99,
        0xBB, 0xBB, 0x67, 0x63, 0x6E, 0x0E, 0xEC, 0xCC, 0xDD, 0xDC, 0x99, 0x9F, 0xBB, 0xB9, 0x33, 0x3E,
    ]
)
NDS_LOGO = bytes(
    [
        0x24, 0xFF, 0xAE, 0x51, 0x69, 0x9A, 0xA2, 0x21, 0x3D, 0x84, 0x82, 0x0A, 0x84, 0xE4, 0x09, 0xAD,
        0x11, 0x24, 0x8B, 0x98, 0xC0, 0x81, 0x7F, 0x21, 0xA3, 0x52, 0xBE, 0x19, 0x93, 0x09, 0xCE, 0x20,
        0x10, 0x46, 0x4A, 0x4A, 0xF8, 0x27, 0x31, 0xEC, 0x58, 0xC7, 0xE8, 0x33, 0x82, 0xE3, 0xCE, 0xBF,
        0x85, 0xF4, 0xDF, 0x94, 0xCE, 0x4B, 0x09, 0xC1, 0x94, 0x56, 0x8A, 0xC0, 0x13, 0x72, 0xA7, 0xFC,
        0x9F, 0x84, 0x4D, 0x73, 0xA3, 0xCA, 0x9A, 0x61, 0x58, 0x97, 0xA3, 0x27, 0xFC, 0x03, 0x98, 0x76,
        0x23, 0x1D, 0xC7, 0x61, 0x03, 0x04, 0xAE, 0x56, 0xBF, 0x38, 0x84, 0x00, 0x40, 0xA7, 0x0E, 0xFD,
        0xFF, 0x52, 0xFE, 0x03, 0x6F, 0x95, 0x30, 0xF1, 0x97, 0xFB, 0xC0, 0x85, 0x60, 0xD6, 0x80, 0x25,
        0xA9, 0x63, 0xBE, 0x03, 0x01, 0x4E, 0x38, 0xE2, 0xF9, 0xA2, 0x34, 0xFF, 0xBB, 0x3E, 0x03, 0x44,
        0x78, 0x00, 0x90, 0xCB, 0x88, 0x11, 0x3A, 0x94, 0x65, 0xC0, 0x7C, 0x63, 0x87, 0xF0, 0x3C, 0xAF,
        0xD6, 0x25, 0xE4, 0x8B, 0x38, 0x0A, 0xAC, 0x72, 0x21, 0xD4, 0xF8, 0x07,
    ]
)

SYNTH_ROM_SIZE = 0x400
SYNTH_PREAMBLE = 0x2000
SYNTH_SAVE = 0x04
SYNTH_GHOST = 0x10
SYNTH_SLEEP = 0x00FE

SAVE_TYPES = {
    0x00: ("EEPROM 512 bytes", False, 512, "4 Kbit · <256 Mbit ROM"),
    0x01: ("EEPROM 512 bytes", False, 512, "4 Kbit · 256 Mbit ROM"),
    0x02: ("EEPROM 8 KiB", False, 8192, "64 Kbit · <256 Mbit ROM"),
    0x03: ("EEPROM 8 KiB", False, 8192, "64 Kbit · 256 Mbit ROM"),
    0x04: ("FLASH 64 KiB Atmel + RTC", True, 65536, "512 Kbit · ID 3D1F"),
    0x05: ("FLASH 64 KiB Atmel", False, 65536, "512 Kbit · ID 3D1F"),
    0x06: ("FLASH 64 KiB SST + RTC", True, 65536, "512 Kbit · ID D4BF"),
    0x07: ("FLASH 64 KiB SST", False, 65536, "512 Kbit · ID D4BF"),
    0x08: ("FLASH 64 KiB Panasonic + RTC", True, 65536, "512 Kbit · ID 1B32"),
    0x09: ("FLASH 64 KiB Panasonic", False, 65536, "512 Kbit · ID 1B32"),
    0x0A: ("FLASH 128 KiB Macronix + RTC", True, 131072, "1 Mbit · ID 09C2"),
    0x0B: ("FLASH 128 KiB Macronix", False, 131072, "1 Mbit · ID 09C2"),
    0x0C: ("FLASH 128 KiB Sanyo + RTC", True, 131072, "1 Mbit · ID 1362"),
    0x0D: ("FLASH 128 KiB Sanyo", False, 131072, "1 Mbit · ID 1362"),
    0x0E: ("SRAM / FRAM 32 KiB", False, 32768, "256 Kbit"),
}

GB_CART_TYPES = {
    0x00: "ROM ONLY",
    0x01: "MBC1",
    0x02: "MBC1+RAM",
    0x03: "MBC1+RAM+BATTERY",
    0x05: "MBC2",
    0x06: "MBC2+BATTERY",
    0x08: "ROM+RAM",
    0x09: "ROM+RAM+BATTERY",
    0x0B: "MMM01",
    0x0C: "MMM01+RAM",
    0x0D: "MMM01+RAM+BATTERY",
    0x0F: "MBC3+TIMER+BATTERY",
    0x10: "MBC3+TIMER+RAM+BATTERY",
    0x11: "MBC3",
    0x12: "MBC3+RAM",
    0x13: "MBC3+RAM+BATTERY",
    0x19: "MBC5",
    0x1A: "MBC5+RAM",
    0x1B: "MBC5+RAM+BATTERY",
    0x1C: "MBC5+RUMBLE",
    0x1D: "MBC5+RUMBLE+RAM",
    0x1E: "MBC5+RUMBLE+RAM+BATTERY",
    0x20: "MBC6",
    0x22: "MBC7+SENSOR+RUMBLE+RAM+BATTERY",
    0xFC: "POCKET CAMERA",
    0xFD: "BANDAI TAMA5",
    0xFE: "HuC3",
    0xFF: "HuC1+RAM+BATTERY",
}

GB_RAM_SIZES = {
    0x00: 0,
    0x01: 2 * 1024,
    0x02: 8 * 1024,
    0x03: 32 * 1024,
    0x04: 128 * 1024,
    0x05: 64 * 1024,
}


class KgbError(Exception):
    pass


def align64(x: int) -> int:
    return (x + 0x3F) & ~0x3F


def align_up(n: int, a: int) -> int:
    return (n + (a - 1)) & ~(a - 1)


def u16(buf: bytes, off: int) -> int:
    return struct.unpack_from("<H", buf, off)[0]


def u32(buf: bytes, off: int) -> int:
    return struct.unpack_from("<I", buf, off)[0]


def put_u32(buf: bytearray, off: int, value: int) -> None:
    struct.pack_into("<I", buf, off, value & 0xFFFFFFFF)


def put_u16(buf: bytearray, off: int, value: int) -> None:
    struct.pack_into("<H", buf, off, value & 0xFFFF)


def ascii_field(buf: bytes, start: int, length: int) -> str:
    raw = buf[start : start + length]
    end = raw.find(b"\x00")
    if end >= 0:
        raw = raw[:end]
    return "".join(chr(b) for b in raw if 0x20 <= b < 0x7F).strip()


def crc16(data: bytes, start: int = 0, end: int | None = None) -> int:
    crc = 0xFFFF
    stop = len(data) if end is None else min(end, len(data))
    for i in range(start, stop):
        crc ^= data[i]
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if (crc & 1) else (crc >> 1)
    return crc & 0xFFFF


def rgb555(r: int, g: int, b: int) -> int:
    return ((b >> 3) << 10) | ((g >> 3) << 5) | (r >> 3)


def expand555(color: int) -> tuple[int, int, int]:
    return (
        round(((color & 31) * 255) / 31),
        round((((color >> 5) & 31) * 255) / 31),
        round((((color >> 10) & 31) * 255) / 31),
    )


def rom_hashes(data: bytes) -> dict[str, str]:
    return {
        "crc32": f"{zlib.crc32(data) & 0xFFFFFFFF:08X}",
        "md5": hashlib.md5(data).hexdigest(),
        "sha1": hashlib.sha1(data).hexdigest(),
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def describe_save(save_id: int) -> dict:
    known = SAVE_TYPES.get(save_id)
    if known is None:
        return {"id": save_id, "name": "No save chip", "rtc": False, "bytes": None, "alias": "AGB_FIRM stores nothing"}
    name, rtc, nbytes, alias = known
    return {"id": save_id, "name": name, "rtc": rtc, "bytes": nbytes, "alias": alias}


def gba_header_checksum(header: bytes) -> int:
    chk = 0
    for i in range(0xA0, 0xBD):
        chk = (chk - header[i]) & 0xFF
    return (chk - 0x19) & 0xFF


def read_gba_header(rom: bytes) -> dict:
    checksum = gba_header_checksum(rom) if len(rom) >= 0xBE else 0
    return {
        "title": ascii_field(rom, 0xA0, 12),
        "game_code": ascii_field(rom, 0xAC, 4),
        "maker": ascii_field(rom, 0xB0, 2),
        "version": rom[0xBC] if len(rom) > 0xBC else 0,
        "header_checksum": checksum,
        "checksum_ok": len(rom) > 0xBD and rom[0xB2] == 0x96 and rom[0xBD] == checksum,
        "logo_ok": len(rom) >= 0x14 and rom[0x04:0x14] == GBA_LOGO_16,
    }


def logo_at(code: bytes, off: int) -> bool:
    if off < 0 or off + 0xBE > len(code):
        return False
    if code[off + 0x04 : off + 0x14] != GBA_LOGO_16:
        return False
    if code[off + 0xB2] != 0x96:
        return False
    return code[off + 0xBD] == gba_header_checksum(code[off : off + 0xC0])


def find_rom_start(code: bytes) -> int | None:
    if logo_at(code, 0):
        return 0
    if logo_at(code, 0x2000):
        return 0x2000
    limit = len(code) - 0xBE
    off = 4
    while off <= limit:
        if off != 0x2000 and code[off + 0x04] == 0x24 and logo_at(code, off):
            return off
        off += 4
    return None


def find_caa_footer(code: bytes) -> tuple[int, bool] | None:
    fallback: tuple[int, bool] | None = None
    i = len(code) - 4
    while i >= 0x350:
        if code[i : i + 4] == b".CAA":
            start = i - 0x350
            if start + 0x360 <= len(code):
                rom_size = u32(code, start + 0x04)
                version = u32(code, start + 0x354)
                near_end = len(code) - (start + 0x360) <= 0x1000
                sane = 0xC0 <= rom_size <= start
                if version == 1 and sane and near_end:
                    return start, True
                if fallback is None and sane:
                    fallback = (start, True)
        i -= 1
    if fallback:
        return fallback
    if len(code) >= 0x360:
        return len(code) - 0x360, False
    return None


def gb_header_checksum(rom: bytes, header_offset: int = 0x100) -> int:
    chk = 0
    for i in range(header_offset + 0x34, header_offset + 0x4D):
        chk = (chk - rom[i] - 1) & 0xFF
    return chk


def verify_gb_checksum(rom: bytes, header_offset: int = 0x100) -> bool:
    if len(rom) < header_offset + 0x50:
        return False
    return gb_header_checksum(rom, header_offset) == rom[header_offset + 0x4D]


def gb_global_checksum(rom: bytes, header_offset: int = 0x100) -> int:
    total = 0
    for i, b in enumerate(rom):
        if i in (header_offset + 0x4E, header_offset + 0x4F):
            continue
        total = (total + b) & 0xFFFF
    return total


def gb_rom_size_bytes(code: int) -> int:
    if code <= 0x08:
        return 32 * 1024 * (1 << code)
    if code == 0x52:
        return 72 * 16 * 1024
    if code == 0x53:
        return 80 * 16 * 1024
    if code == 0x54:
        return 96 * 16 * 1024
    return 0


def read_gb_header(rom: bytes, header_offset: int = 0x100) -> dict:
    logo_ok = len(rom) >= header_offset + 0x04 + len(GB_LOGO) and rom[header_offset + 0x04 : header_offset + 0x34] == GB_LOGO
    cgb_flag = rom[header_offset + 0x43] if len(rom) > header_offset + 0x43 else 0
    cgb_only = cgb_flag == 0xC0
    cgb_supported = cgb_flag in (0x80, 0xC0)
    title_len = 11 if cgb_supported else 15
    title = ascii_field(rom, header_offset + 0x34, title_len)
    maker_code = ascii_field(rom, header_offset + 0x3F, 4) if cgb_supported else ""
    cart_type = rom[header_offset + 0x47] if len(rom) > header_offset + 0x47 else 0
    rom_code = rom[header_offset + 0x48] if len(rom) > header_offset + 0x48 else 0
    ram_code = rom[header_offset + 0x49] if len(rom) > header_offset + 0x49 else 0
    header_chk = rom[header_offset + 0x4D] if len(rom) > header_offset + 0x4D else 0
    stored_global = (
        ((rom[header_offset + 0x4E] << 8) | rom[header_offset + 0x4F])
        if len(rom) >= header_offset + 0x50
        else 0
    )
    return {
        "title": title,
        "manufacturer_code": maker_code,
        "cgb_flag": cgb_flag,
        "cgb_supported": cgb_supported,
        "cgb_only": cgb_only,
        "sgb_flag": rom[header_offset + 0x46] if len(rom) > header_offset + 0x46 else 0,
        "cartridge_type": cart_type,
        "cartridge_type_name": GB_CART_TYPES.get(cart_type, f"Unknown (0x{cart_type:02X})"),
        "rom_size": gb_rom_size_bytes(rom_code) or len(rom),
        "ram_size": GB_RAM_SIZES.get(ram_code, 0),
        "version": rom[header_offset + 0x4C] if len(rom) > header_offset + 0x4C else 0,
        "header_checksum": header_chk,
        "checksum_ok": verify_gb_checksum(rom, header_offset),
        "global_checksum": stored_global,
        "global_checksum_ok": len(rom) >= header_offset + 0x50 and stored_global == gb_global_checksum(rom, header_offset),
        "logo_ok": logo_ok,
    }


def extract_gb_from_romfs(data: bytes, ncch: int, romfs_media: int, romfs_size_media: int) -> tuple[bytes, dict, str, str | None] | None:
    if romfs_media <= 0:
        return None
    romfs_off = ncch + romfs_media * 0x200
    if romfs_off >= len(data):
        return None
    romfs_end = min(len(data), romfs_off + romfs_size_media * 0x200) if romfs_size_media > 0 else len(data)

    candidates: list[int] = []

    def add_candidate(off: int) -> None:
        if romfs_off <= off and off + 0x28 <= romfs_end and u32(data, off) == 0x28 and off not in candidates:
            candidates.append(off)

    if romfs_off + 0x5C <= romfs_end and data[romfs_off : romfs_off + 4] == b"IVFC":
        master_hash_size = u32(data, romfs_off + 0x08)
        shift = u32(data, romfs_off + 0x4C)
        if 9 <= shift <= 20:
            add_candidate(romfs_off + align_up(0x5C + master_hash_size, 1 << shift))
        l3_lo = u32(data, romfs_off + 0x3C)
        l3_hi = u32(data, romfs_off + 0x40)
        if l3_hi == 0 and l3_lo > 0:
            add_candidate(romfs_off + l3_lo)
    add_candidate(romfs_off)
    add_candidate(romfs_off + 0x1000)

    for l3 in candidates:
        header_len = u32(data, l3)
        file_meta_off = u32(data, l3 + 0x1C)
        file_meta_len = u32(data, l3 + 0x20)
        file_data_off = u32(data, l3 + 0x24)
        if header_len < 0x28 or file_meta_len == 0 or file_data_off == 0:
            continue
        meta_start = l3 + file_meta_off
        meta_end = min(romfs_end, meta_start + file_meta_len)
        data_base = l3 + file_data_off
        if meta_start >= romfs_end or data_base >= romfs_end:
            continue
        p = meta_start
        while p + 0x20 <= meta_end:
            data_off_lo = u32(data, p + 0x08)
            data_off_hi = u32(data, p + 0x0C)
            size_lo = u32(data, p + 0x10)
            size_hi = u32(data, p + 0x14)
            name_len = u32(data, p + 0x1C)
            data_off = data_off_lo + (data_off_hi << 32)
            size = size_lo + (size_hi << 32)
            if 0 < name_len <= 512 and p + 0x20 + name_len <= meta_end:
                name = utf16le(data, p + 0x20, name_len)
                if size >= 0x150 and data_base + data_off + size <= romfs_end:
                    cand = data[data_base + data_off : data_base + data_off + size]
                    if cand[0x104:0x134] == GB_LOGO and verify_gb_checksum(cand, 0x100):
                        header = read_gb_header(cand, 0x100)
                        exact = header["rom_size"] if 0 < header["rom_size"] <= len(cand) else len(cand)
                        return cand[:exact], header, "romfs-file", name
            entry_size = (0x20 + name_len + 3) & ~3
            p += max(0x20, entry_size)

    # Fallback raw signature scan inside bounded RomFS.
    idx = data.find(GB_LOGO, romfs_off, romfs_end)
    while idx != -1:
        start = idx - 0x104
        if start >= romfs_off and start + 0x150 <= romfs_end and verify_gb_checksum(data[start : start + 0x150], 0x100):
            header = read_gb_header(data[start:romfs_end], 0x100)
            size = header["rom_size"] if 0 < header["rom_size"] <= romfs_end - start else romfs_end - start
            return data[start : start + size], header, "romfs-scan", None
        idx = data.find(GB_LOGO, idx + 4, romfs_end)
    return None


def blz_decompress(data: bytes) -> bytes:
    if len(data) < 8:
        raise KgbError("BLZ payload is shorter than the 8-byte footer.")
    header = u32(data, len(data) - 8)
    extra = u32(data, len(data) - 4)
    compressed_size = header & 0x00FFFFFF
    footer_size = header >> 24
    if footer_size < 8 or compressed_size < footer_size or compressed_size > len(data):
        raise KgbError("BLZ footer is not plausible.")
    if extra > 64 * 1024 * 1024 or len(data) + extra > 64 * 1024 * 1024:
        raise KgbError("BLZ output is unreasonably large.")
    out = bytearray(len(data) + extra)
    out[: len(data)] = data
    src = len(data) - footer_size
    dst = len(out)
    end = len(data) - compressed_size
    while src > end:
        src -= 1
        flags = out[src]
        for _ in range(8):
            if src <= end:
                break
            if flags & 0x80:
                if src < end + 2:
                    raise KgbError("BLZ stream truncated inside a back-reference.")
                src -= 1
                b1 = out[src]
                src -= 1
                b2 = out[src]
                length = (b1 >> 4) + 3
                disp = (((b1 & 0x0F) << 8) | b2) + 3
                for _j in range(length):
                    dst -= 1
                    if dst < 0 or dst + disp >= len(out):
                        raise KgbError("BLZ back-reference walked out of range.")
                    out[dst] = out[dst + disp]
            else:
                src -= 1
                dst -= 1
                if dst < 0 or src < 0:
                    raise KgbError("BLZ literal walked out of range.")
                out[dst] = out[src]
            flags = (flags << 1) & 0xFF
    return bytes(out)


def morton8(i: int) -> tuple[int, int]:
    x = (i & 1) | ((i & 4) >> 1) | ((i & 16) >> 2)
    y = ((i & 2) >> 1) | ((i & 8) >> 2) | ((i & 32) >> 3)
    return x, y


def decode_rgb565_icon(src: bytes, size: int = 48) -> bytes:
    rgba = bytearray(size * size * 4)
    tiles = size // 8
    o = 0
    for tile in range(tiles * tiles):
        tile_x = tile % tiles
        tile_y = tile // tiles
        for p in range(64):
            x, y = morton8(p)
            pix = src[o] | (src[o + 1] << 8)
            o += 2
            r = round(((pix >> 11) & 0x1F) * (255 / 31))
            g = round(((pix >> 5) & 0x3F) * (255 / 63))
            b = round((pix & 0x1F) * (255 / 31))
            di = ((tile_y * 8 + y) * size + (tile_x * 8 + x)) * 4
            rgba[di : di + 4] = bytes((r, g, b, 255))
    return bytes(rgba)


def encode_rgb565_icon(rgba: bytes, size: int = 48) -> bytes:
    out = bytearray(size * size * 2)
    tiles = size // 8
    o = 0
    for tile in range(tiles * tiles):
        tile_x = tile % tiles
        tile_y = tile // tiles
        for p in range(64):
            x, y = morton8(p)
            di = ((tile_y * 8 + y) * size + (tile_x * 8 + x)) * 4
            r, g, b = rgba[di], rgba[di + 1], rgba[di + 2]
            pix = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
            out[o] = pix & 0xFF
            out[o + 1] = (pix >> 8) & 0xFF
            o += 2
    return bytes(out)


def utf16le(data: bytes, start: int, nbytes: int) -> str:
    raw = data[start : start + nbytes]
    chars = []
    for i in range(0, len(raw) - 1, 2):
        c = raw[i] | (raw[i + 1] << 8)
        if c == 0:
            break
        chars.append(chr(c))
    return "".join(chars).strip()


def parse_smdh(data: bytes) -> tuple[dict, bytes] | None:
    if len(data) < 4 or data[:4] != b"SMDH":
        return None
    langs = [
        "Japanese",
        "English",
        "French",
        "German",
        "Italian",
        "Spanish",
        "Simplified Chinese",
        "Korean",
        "Dutch",
        "Portuguese",
        "Russian",
        "Traditional Chinese",
    ]
    chosen = {"language": "Unknown", "short": "", "long": "", "publisher": ""}
    for idx in (1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11):
        base = 0x8 + idx * 0x200
        if base + 0x200 > len(data):
            break
        short = utf16le(data, base, 0x80)
        long = utf16le(data, base + 0x80, 0x100)
        publisher = utf16le(data, base + 0x180, 0x80)
        if short or long or publisher:
            chosen = {"language": langs[idx], "short": short, "long": long, "publisher": publisher}
            break
    icon = b""
    if len(data) >= 0x24C0 + 0x1200:
        icon = decode_rgb565_icon(data[0x24C0 : 0x24C0 + 0x1200], 48)
    return chosen, icon


def trim_ff(rom: bytes) -> bytes:
    end = len(rom)
    while end > 0xC0 and rom[end - 1] == 0xFF:
        end -= 1
    return rom[:end]


def sanitize(name: str) -> str:
    cleaned = "".join(" " if c in '<>:"/\\|?*' or ord(c) < 32 else c for c in name)
    cleaned = " ".join(cleaned.split()).strip()
    return cleaned[:80] or "extracted"


def read_exefs_name(data: bytes, off: int) -> str:
    raw = data[off : off + 8]
    end = raw.find(b"\x00")
    if end >= 0:
        raw = raw[:end]
    return raw.decode("ascii", "replace")


def parse_cia(data: bytes) -> dict:
    warnings: list[str] = []
    if len(data) < 0x200:
        raise KgbError("File is too small to be a CIA or NCCH.")
    if data[0x100:0x104] == b"NCCH":
        ncch = 0
        cert_size = ticket_size = tmd_size = meta_size = content_size = 0
        warnings.append("Input is a bare NCCH/CXI, not a CIA wrapper. Parsing the container directly.")
    else:
        header_size = u32(data, 0x00)
        cert_size = u32(data, 0x08)
        ticket_size = u32(data, 0x0C)
        tmd_size = u32(data, 0x10)
        meta_size = u32(data, 0x14)
        content_size = struct.unpack_from("<Q", data, 0x18)[0]
        if header_size < 0x20 or header_size > len(data):
            raise KgbError(f"CIA header size {header_size} is not plausible.")
        ncch = align64(header_size) + align64(cert_size) + align64(ticket_size) + align64(tmd_size)
    if ncch + 0x200 > len(data) or data[ncch + 0x100 : ncch + 0x104] != b"NCCH":
        raise KgbError("NCCH magic not found. This is not an unwrapped Virtual Console CIA.")
    title_id = f"{u32(data, ncch + 0x11C):08X}{u32(data, ncch + 0x118):08X}"
    product = ascii_field(data, ncch + 0x150, 16)
    encrypted = (data[ncch + 0x18F] & 0x04) == 0
    if encrypted:
        warnings.append("NCCH flags[7] NoCrypto is clear. The content is probably still AES-encrypted; decrypt with GodMode9 first.")
    exefs_media = u32(data, ncch + 0x1A0)
    exefs = ncch + exefs_media * 0x200 if exefs_media > 0 else 0
    romfs_media = u32(data, ncch + 0x1B0)
    romfs_size_media = u32(data, ncch + 0x1B4)
    romfs_off = ncch + romfs_media * 0x200 if romfs_media > 0 else 0

    code_compressed = False
    if exefs_media > 0 and ncch + 0x200 + 0x0D < exefs and ncch + 0x20D < len(data):
        code_compressed = (data[ncch + 0x20D] & 0x01) != 0

    names: list[str] = []
    code_off = code_size = icon_off = icon_size = -1
    if exefs_media > 0 and exefs + 0x200 <= len(data):
        for i in range(10):
            ent = exefs + i * 16
            name = read_exefs_name(data, ent)
            names.append(name)
            if not name:
                continue
            off = u32(data, ent + 8)
            size = u32(data, ent + 12)
            abs_off = exefs + 0x200 + off
            if name in (".code", "code"):
                code_off, code_size = abs_off, size
            elif name == "icon":
                icon_off, icon_size = abs_off, size
    elif romfs_media == 0:
        raise KgbError("ExeFS and RomFS offsets are both missing or point outside the file.")

    smdh = None
    icon = b""
    if icon_off >= 0 and icon_size > 0 and icon_off + icon_size <= len(data):
        parsed = parse_smdh(data[icon_off : icon_off + icon_size])
        if parsed:
            smdh, icon = parsed
        else:
            warnings.append('ExeFS "icon" is not an SMDH (magic mismatch).')
    else:
        warnings.append("No SMDH icon in ExeFS.")

    code = None
    decompressed = False
    if code_off >= 0 and code_size > 0:
        if code_off + code_size > len(data):
            raise KgbError(".code extends past the end of the file.")
        code = data[code_off : code_off + code_size]
        if code_compressed:
            try:
                code = blz_decompress(code)
                decompressed = True
                warnings.append("ExeFS .code was BLZ-compressed and has been decompressed.")
            except KgbError as exc:
                warnings.append(f"Compressed-.code flag is set but BLZ failed ({exc}). Scanning the raw bytes.")

    rom_start = find_rom_start(code) if code is not None else None
    if code is not None and rom_start is not None:
        found = find_caa_footer(code)
        if found is None:
            raise KgbError(".code is too small to contain a 0x360 AGB_FIRM footer.")
        footer_start, trusted_magic = found
        if not trusted_magic:
            warnings.append("'.CAA' magic was not found. Using the last 0x360 bytes as a fallback footer.")
        footer = code[footer_start : footer_start + 0x360]
        caa_version = u32(footer, 0x354)
        if caa_version != 1 and trusted_magic:
            warnings.append(f".CAA version is {caa_version}, expected 1.")
        rom_size = u32(footer, 0x04)
        rom_end = rom_start + rom_size
        trusted = True
        if not (rom_size >= 0xC0 and rom_start < rom_end <= footer_start):
            trusted = False
            rom_end = footer_start
            warnings.append(
                f"Footer rom_size 0x{rom_size:x} is not usable. Slicing from the GBA header to the .CAA footer instead."
            )
        elif rom_end < footer_start:
            warnings.append(
                f"{footer_start - rom_end} bytes sit between the declared ROM end and the .CAA footer (left out of the .gba)."
            )
        rom = code[rom_start:rom_end]
        gba = read_gba_header(rom)
        if not gba["checksum_ok"]:
            warnings.append("GBA header checksum or fixed 0x96 byte does not verify.")
        if rom_start == 0x2000:
            warnings.append("Stripped an 8192-byte AGB_FIRM boot preamble before the cartridge header.")
        elif rom_start > 0:
            warnings.append(f"Stripped a {rom_start}-byte preamble before the cartridge header.")
        save = describe_save(u32(footer, 0x08))
        return {
            "system": "gba",
            "rom_source": "exefs-code",
            "romfs_path": None,
            "warnings": warnings,
            "title_id": title_id,
            "product_code": product,
            "encrypted": encrypted,
            "code_compressed": code_compressed,
            "decompressed": decompressed,
            "offsets": {
                "cia_header": 0,
                "cert_size": cert_size,
                "ticket_size": ticket_size,
                "tmd_size": tmd_size,
                "meta_size": meta_size,
                "content_size": content_size,
                "ncch": ncch,
                "exefs": exefs,
                "romfs": romfs_off,
                "code_in_file": code_off,
                "agb_firm_preamble_in_code": 0,
                "gba_rom_start_in_code": rom_start,
                "caa_footer_in_code": footer_start,
                "rom_in_file": None if decompressed else code_off + rom_start,
                "smdh_icon_in_file": icon_off,
            },
            "preamble_bytes": rom_start,
            "gba": gba,
            "gb": None,
            "rom": rom,
            "rom_size_trusted": trusted,
            "footer": footer,
            "caa": {
                "magic": ".CAA" if trusted_magic else None,
                "version": caa_version,
                "rom_size": rom_size,
                "rom_size_trusted": trusted,
                "save_type": save["id"],
                "save_type_name": save["name"],
                "save_alias": save["alias"],
                "save_bytes": save["bytes"],
                "rtc": save["rtc"],
                "lcd_ghosting": u32(footer, 0x20),
                "sleep_combo": struct.unpack_from("<H", footer, 0x0E)[0],
                "flash_eeprom_config_hex": footer[0x10:0x20].hex().upper(),
                "descriptor_offset": u32(footer, 0x358),
                "descriptor_count_shifted": u32(footer, 0x35C),
                "video_lut_hex": footer[0x24 : 0x24 + 0x300].hex().upper(),
                "footer_hex": footer.hex().upper(),
            },
            "smdh": smdh,
            "icon": icon,
        }

    if romfs_media > 0 and romfs_off < len(data):
        gb_found = extract_gb_from_romfs(data, ncch, romfs_media, romfs_size_media)
        if gb_found is not None:
            rom, gb_header, source, romfs_path = gb_found
            system = "gbc" if gb_header["cgb_supported"] else "gb"
            if source == "romfs-scan":
                warnings.append("Found GB/GBC ROM by scanning RomFS bytes (IVFC Level 3 file table unavailable).")
            elif romfs_path:
                warnings.append(f"Extracted {system.upper()} ROM from RomFS ({romfs_path}).")
            return {
                "system": system,
                "rom_source": source,
                "romfs_path": romfs_path,
                "warnings": warnings,
                "title_id": title_id,
                "product_code": product,
                "encrypted": encrypted,
                "code_compressed": code_compressed,
                "decompressed": decompressed,
                "offsets": {
                    "cia_header": 0,
                    "cert_size": cert_size,
                    "ticket_size": ticket_size,
                    "tmd_size": tmd_size,
                    "meta_size": meta_size,
                    "content_size": content_size,
                    "ncch": ncch,
                    "exefs": exefs,
                    "romfs": romfs_off,
                    "code_in_file": code_off,
                    "agb_firm_preamble_in_code": 0,
                    "gba_rom_start_in_code": 0,
                    "caa_footer_in_code": 0,
                    "rom_in_file": None,
                    "smdh_icon_in_file": icon_off,
                },
                "preamble_bytes": 0,
                "gba": None,
                "gb": gb_header,
                "rom": rom,
                "rom_size_trusted": True,
                "footer": b"",
                "caa": None,
                "smdh": smdh,
                "icon": icon,
            }

    if encrypted:
        raise KgbError("No GBA, GB, or GBC ROM found. This CIA appears AES-encrypted; decrypt with GodMode9 first.")
    raise KgbError("No GBA header in .code and no GB/GBC cartridge in RomFS.")


def list_nitro_files(rom: bytes) -> list[dict]:
    fnt_off = u32(rom, 0x40)
    fnt_size = u32(rom, 0x44)
    fat_off = u32(rom, 0x48)
    fat_size = u32(rom, 0x4C)
    if fnt_off < 0x200 or fnt_size < 8 or fat_off < 0x200 or fat_size < 8:
        return []
    if fnt_off + fnt_size > len(rom) or fat_off + fat_size > len(rom):
        return []
    dir_count = u16(rom, fnt_off + 6)
    if dir_count < 1 or dir_count > 1024:
        return []
    files: list[dict] = []
    seen: set[int] = set()

    def walk(dir_id: int, prefix: str, depth: int) -> None:
        if depth > 6 or dir_id in seen:
            return
        seen.add(dir_id)
        idx = dir_id - 0xF000
        if idx < 0 or idx >= dir_count:
            return
        base = fnt_off + idx * 8
        if base + 8 > fnt_off + fnt_size:
            return
        p = fnt_off + u32(rom, base)
        file_id = u16(rom, base + 4)
        end = fnt_off + fnt_size
        guard = 0
        while p < end and guard < 4000:
            guard += 1
            length = rom[p]
            p += 1
            if length == 0:
                break
            is_dir = (length & 0x80) != 0
            n = length & 0x7F
            if p + n > end:
                break
            name = rom[p : p + n].decode("latin1")
            p += n
            if is_dir:
                if p + 2 > end:
                    break
                sub = u16(rom, p)
                p += 2
                walk(sub, f"{prefix}{name}/", depth + 1)
            else:
                slot = file_id
                file_id += 1
                if slot * 8 + 8 > fat_size:
                    continue
                start = u32(rom, fat_off + slot * 8)
                stop = u32(rom, fat_off + slot * 8 + 4)
                files.append({"name": prefix + name, "start": start, "size": stop - start if stop >= start else 0})

    walk(0xF000, "", 0)
    return files


def decode_nds_banner_icon(banner: bytes) -> bytes | None:
    if len(banner) < 0x240:
        return None
    rgba = bytearray(32 * 32 * 4)
    pal = [expand555(u16(banner, 0x220 + i * 2)) for i in range(16)]
    for ty in range(4):
        for tx in range(4):
            tile = 0x20 + (ty * 4 + tx) * 32
            for py in range(8):
                for px in range(0, 8, 2):
                    byte = banner[tile + py * 4 + px // 2]
                    for k, color_idx in enumerate((byte & 0xF, byte >> 4)):
                        o = ((ty * 8 + py) * 32 + tx * 8 + px + k) * 4
                        if color_idx == 0:
                            rgba[o : o + 4] = b"\x00\x00\x00\x00"
                        else:
                            r, g, b = pal[color_idx]
                            rgba[o : o + 4] = bytes((r, g, b, 255))
    return bytes(rgba)


def parse_nds(rom: bytes) -> dict:
    if len(rom) < 0x160 or rom[0xC0 : 0xC0 + len(NDS_LOGO)] != NDS_LOGO:
        raise KgbError("Not an NDS cartridge. The Nintendo logo at 0xC0 never matched.")
    warnings: list[str] = []
    logo_crc_ok = crc16(rom, 0xC0, 0x15C) == u16(rom, 0x15C)
    header_crc_ok = crc16(rom, 0, 0x15E) == u16(rom, 0x15E)
    if not logo_crc_ok:
        warnings.append("Logo CRC does not match.")
    if not header_crc_ok:
        warnings.append("Header CRC does not match.")
    banner_off = u32(rom, 0x68)
    banner_title = ""
    banner_icon = None
    if banner_off >= 0x200 and banner_off + 0x840 <= len(rom):
        banner = rom[banner_off : banner_off + 0x840]
        if crc16(banner, 0x20, 0x840) != u16(banner, 2):
            warnings.append("Banner CRC does not match.")
        banner_title = utf16le(banner, 0x340, 256) or utf16le(banner, 0x240, 256)
        banner_icon = decode_nds_banner_icon(banner)
    else:
        warnings.append("No banner found.")
    files = list_nitro_files(rom)
    embedded_rom = None
    for f in sorted(files, key=lambda item: (0 if item["name"].lower() == "rom.gba" else 1 if item["name"].lower().endswith((".gba", ".gbc", ".gb")) else 2)):
        start, size = f["start"], f["size"]
        if size < 0xC0 or start + size > len(rom):
            continue
        blob = rom[start : start + size]
        gba_head = read_gba_header(blob)
        if gba_head["logo_ok"]:
            embedded_rom = {"name": f["name"], "system": "gba", "rom": blob, "header": gba_head}
            break
        if len(blob) >= 0x150 and blob[0x104:0x134] == GB_LOGO and verify_gb_checksum(blob, 0x100):
            gb_head = read_gb_header(blob, 0x100)
            sys_name = "gbc" if gb_head["cgb_supported"] else "gb"
            embedded_rom = {"name": f["name"], "system": sys_name, "rom": blob, "header": gb_head}
            break
    return {
        "title": ascii_field(rom, 0, 12),
        "game_code": ascii_field(rom, 0x0C, 4),
        "maker": ascii_field(rom, 0x10, 2),
        "header_crc_ok": header_crc_ok,
        "logo_crc_ok": logo_crc_ok,
        "banner_title": banner_title,
        "banner_icon": banner_icon,
        "files": files,
        "embedded": embedded_rom,
        "warnings": warnings,
    }


PLAYER_CODE = "KGBE"  # Every playable file carries this code, so it never passes for a retail DS game.
PLAYER_FILE = "ds-player.bin"
PLAYER_INFO = 0x17FFF0  # Where ds-player/ expects its game, counted from the start of its program.
PLAYER_GAME = 0x180000
PLAYER_ROOM = 0x17F000
PLAYER_ARM9_ENTRY = 0x02000800
PLAYER_ARM7_RAM = 0x02380000
PLAYER_MAX_GAME = PLAYER_ARM7_RAM - 0x02000000 - PLAYER_GAME
# Cartridge types the DS player emulates: plain, MBC1, MBC2, MBC3, MBC5, HuC1 and HuC3.
PLAYER_CARTRIDGES = {0, 1, 2, 3, 5, 6, 8, 9, *range(0x0F, 0x14), *range(0x19, 0x1F), 0xFE, 0xFF}


def runs_on_ds(rom: bytes) -> bool:
    """Whether a ROM can run on a DS inside KGB's own player. GBA games never can."""
    return 0x8000 <= len(rom) <= PLAYER_MAX_GAME and rom[0x104:0x134] == GB_LOGO and rom[0x147] in PLAYER_CARTRIDGES


def build_player(bundle: bytes, rom: bytes, chip: int = 0) -> tuple[bytes, bytes, bytes]:
    """Put the game where the player looks for it. The layout is in ds-player/tools/bundle.py.

    `chip` names the save chip for the ds-player tests. Real files leave it at 0.
    """
    sizes = struct.unpack_from("<3I", bundle, 4) if len(bundle) >= 16 else (0, 0, 0)
    if bundle[:4] != b"KGBP" or len(bundle) != 16 + sum(sizes) or sizes[0] > PLAYER_ROOM:
        raise KgbError(f"{PLAYER_FILE} is damaged. Download it again.")
    arm9_end = 16 + sizes[0]
    arm7_end = arm9_end + sizes[1]
    info = struct.pack("<4sIII", b"KGBR", len(rom), zlib.crc32(rom), chip)
    arm9 = bundle[16:arm9_end].ljust(PLAYER_INFO, b"\0") + info + rom
    return arm9.ljust(align_up(len(arm9), 4), b"\0"), bundle[arm9_end:arm7_end], bundle[arm7_end:]


def make_nds(rom: bytes, title: str, code: str, maker: str, version: int, embed_name: str) -> bytes:
    """A playable .nds when the game can run on a DS and the player is here, else a file that only stores the ROM."""
    if not runs_on_ds(rom):
        return _pack_nds_carrier(rom, title, code, maker, version, embed_name)
    try:
        bundle = Path(__file__).with_name(PLAYER_FILE).read_bytes()
    except OSError:
        print(f"note      this .nds only stores the ROM. For a playable one, put {PLAYER_FILE} next to kgb.py", file=sys.stderr)
        return _pack_nds_carrier(rom, title, code, maker, version, embed_name)
    return _pack_nds_carrier(rom, title, PLAYER_CODE, "K1", version, embed_name, build_player(bundle, rom))


def _pack_nds_carrier(
    rom: bytes,
    title: str,
    code: str,
    maker: str = "01",
    version: int = 0,
    embed_name: str = "rom.gba",
    player: tuple[bytes, bytes, bytes] | None = None,
) -> bytes:
    """Create a valid DS binary embedding the handheld ROM in NitroFS: a blank one, or `player`."""
    if len(rom) < 0xC0:
        raise KgbError("ROM is too small to pack into an NDS carrier.")
    # Only the website draws the title card. This program just stops, so the screens stay blank.
    arm9 = struct.pack("<I", 0xEAFFFFFE) + b"\x00" * (256 * 192 * 4)
    arm7 = struct.pack("<I", 0xEAFFFFFE)
    names = [embed_name, "readme.txt"]
    if player:
        arm9, arm7, notices = player
        names[1] = "licenses.txt"
    fnt = bytearray(8 + sum(1 + len(n) for n in names) + 1)
    put_u32(fnt, 0, 8)
    put_u16(fnt, 6, 1)
    p = 8
    for name in names:
        b = name.encode("ascii")
        fnt[p] = len(b)
        p += 1
        fnt[p : p + len(b)] = b
        p += len(b)
    fnt[p] = 0

    # Minimal 32x32 4bpp banner icon with index 0 transparent and indices 1..2 filled.
    banner = bytearray(0x840)
    put_u16(banner, 0, 1)
    ink = rgb555(0x0E, 0x0F, 0x0C)
    frame = rgb555(0xCB, 0xD0, 0xD7)
    put_u16(banner, 0x220 + 2, ink)
    put_u16(banner, 0x220 + 4, frame)
    for tile in range(16):
        base = 0x20 + tile * 32
        for y in range(8):
            for x in range(0, 8, 2):
                is_edge = (tile < 4 and y == 0) or (tile >= 12 and y == 7) or (tile % 4 == 0 and x == 0) or (tile % 4 == 3 and x == 6)
                c0 = 2 if is_edge else 1
                c1 = 2 if is_edge else 1
                banner[base + y * 4 + x // 2] = c0 | (c1 << 4)
    badge = "GBC" if embed_name.endswith(".gbc") else "GB" if embed_name.endswith(".gb") else "GBA"
    banner_line = (title or "Untitled" if player else f"{title or 'Untitled'} [{code or '----'}] {badge}")[:128]
    field = bytearray(256)
    _write_utf16(field, 0, 256, banner_line)
    for lang in range(6):
        banner[0x240 + lang * 256 : 0x240 + (lang + 1) * 256] = field
    put_u16(banner, 2, crc16(bytes(banner), 0x20, 0x840))

    readme = (
        f"KGB NDS carrier\nThis is not a port. {embed_name} is the original ROM image, byte for byte.\n"
        f"Booting this file shows blank screens. Extract {embed_name} to play.\n"
    ).encode("ascii")
    if player:
        readme = notices

    cursor = 0x4000
    arm9_off = cursor
    cursor = align_up(cursor + len(arm9), 0x200)
    arm7_off = cursor
    cursor = align_up(cursor + len(arm7), 0x200)
    fnt_off = cursor
    cursor = align_up(cursor + len(fnt), 0x200)
    fat_off = cursor
    cursor = align_up(cursor + 16, 0x200)
    banner_off = cursor
    cursor = align_up(cursor + len(banner), 0x200)
    # A playable file already holds the game inside its program, so its file list points there.
    rom_off = arm9_off + PLAYER_GAME if player else cursor
    if not player:
        cursor = align_up(cursor + len(rom), 4)
    readme_off = cursor
    cursor += len(readme)

    out = bytearray(cursor)
    out[arm9_off : arm9_off + len(arm9)] = arm9
    out[arm7_off : arm7_off + len(arm7)] = arm7
    out[fnt_off : fnt_off + len(fnt)] = fnt
    put_u32(out, fat_off, rom_off)
    put_u32(out, fat_off + 4, rom_off + len(rom))
    put_u32(out, fat_off + 8, readme_off)
    put_u32(out, fat_off + 12, readme_off + len(readme))
    out[banner_off : banner_off + len(banner)] = banner
    out[rom_off : rom_off + len(rom)] = rom
    out[readme_off : readme_off + len(readme)] = readme

    clean_title = (title or "UNTITLED").upper().encode("ascii", "replace")[:12].ljust(12, b"\x00")
    clean_code = "".join(c if c.isalnum() else "X" for c in (code or "KGBX").upper()).ljust(4, "X")[:4].encode("ascii")
    clean_maker = "".join(c if c.isalnum() else "0" for c in (maker or "01").upper()).ljust(2, "0")[:2].encode("ascii")
    out[0:12] = clean_title
    out[0x0C:0x10] = clean_code
    out[0x10:0x12] = clean_maker
    cap = 0
    limit = 0x20000
    while limit < len(out) and cap < 14:
        limit *= 2
        cap += 1
    out[0x14] = cap
    out[0x1E] = version & 0xFF
    put_u32(out, 0x20, arm9_off)
    put_u32(out, 0x24, PLAYER_ARM9_ENTRY if player else 0x02000000)
    put_u32(out, 0x28, 0x02000000)
    put_u32(out, 0x2C, len(arm9))
    put_u32(out, 0x30, arm7_off)
    put_u32(out, 0x34, PLAYER_ARM7_RAM if player else 0x03800000)
    put_u32(out, 0x38, PLAYER_ARM7_RAM if player else 0x03800000)
    put_u32(out, 0x3C, len(arm7))
    put_u32(out, 0x40, fnt_off)
    put_u32(out, 0x44, len(fnt))
    put_u32(out, 0x48, fat_off)
    put_u32(out, 0x4C, 16)
    put_u32(out, 0x60, 0x00586000)
    put_u32(out, 0x64, 0x001808F8)
    put_u32(out, 0x68, banner_off)
    put_u16(out, 0x6C, crc16(bytes(out), 0x4000, 0x8000))
    put_u16(out, 0x6E, 0x051E)
    put_u32(out, 0x80, len(out))
    put_u32(out, 0x84, 0x4000)
    out[0xC0 : 0xC0 + len(NDS_LOGO)] = NDS_LOGO
    put_u16(out, 0x15C, crc16(bytes(out), 0xC0, 0x15C))
    put_u16(out, 0x15E, crc16(bytes(out), 0x00, 0x15E))
    return bytes(out)


def write_png(path: Path, rgba: bytes, w: int, h: int) -> None:
    def chunk(tag: bytes, payload: bytes) -> bytes:
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + rgba[y * w * 4 : (y + 1) * w * 4] for y in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def synthetic_icon_rgba() -> bytes:
    """The KGB mark: a "K" on a game card with one clipped corner. Matches synthetic.ts."""
    rgba = bytearray(48 * 48 * 4)
    red = bytes((0xCF, 0x33, 0x20, 255))
    white = bytes((255, 255, 255, 255))
    shell = bytes((0xCB, 0xD0, 0xD7, 255))
    for y in range(48):
        for x in range(48):
            clipped = x - y > 36
            reach = 18 + abs(2 * y - 47) / 2
            letter = 10 <= y < 38 and (11 <= x < 18 or reach <= x < reach + 8)
            px = shell if clipped else white if letter else red
            i = (y * 48 + x) * 4
            rgba[i : i + 4] = px
    return bytes(rgba)


def _write_utf16(buf: bytearray, offset: int, byte_len: int, text: str) -> None:
    max_chars = byte_len // 2
    for i in range(max_chars):
        c = ord(text[i]) if i < len(text) else 0
        buf[offset + i * 2] = c & 0xFF
        buf[offset + i * 2 + 1] = (c >> 8) & 0xFF


def build_synthetic_rom() -> bytes:
    rom = bytearray(SYNTH_ROM_SIZE)
    rom[0x04:0x14] = GBA_LOGO_16
    rom[0xA0:0xAC] = b"KGB DOSSIER "
    rom[0xAC:0xB0] = b"KGBE"
    rom[0xB0:0xB2] = b"K1"
    rom[0xB2] = 0x96
    rom[0xBD] = gba_header_checksum(rom)
    for i in range(0x100, 0x3F0):
        rom[i] = (i * 17 + 3) & 0xFF
    rom[0x3F0:] = b"\xFF" * (SYNTH_ROM_SIZE - 0x3F0)
    return bytes(rom)


def build_synthetic_gb_rom(cgb: bool = False) -> bytes:
    rom = bytearray(0x8000)
    rom[0x104:0x134] = GB_LOGO
    title = b"KGB GBC" if cgb else b"KGB GB TEST"
    rom[0x134 : 0x134 + len(title)] = title
    if cgb:
        rom[0x13F:0x143] = b"KGBC"
        rom[0x143] = 0xC0
    rom[0x147] = 0x03
    rom[0x148] = 0x00
    rom[0x149] = 0x02
    rom[0x14A] = 0x01
    rom[0x14B] = 0x01
    rom[0x14D] = gb_header_checksum(rom, 0x100)
    for i in range(0x150, 0x7FF0):
        rom[i] = (i * 13 + 7) & 0xFF
    rom[0x7FF0:] = b"\xFF" * 16
    gchk = gb_global_checksum(rom, 0x100)
    rom[0x14E] = (gchk >> 8) & 0xFF
    rom[0x14F] = gchk & 0xFF
    return bytes(rom)


def build_lut() -> bytes:
    lut = bytearray(0x300)
    for i in range(256):
        lut[i * 3] = (i * 200) // 255
        lut[i * 3 + 1] = (i * 180) // 255
        lut[i * 3 + 2] = (i * 140) // 255
    return bytes(lut)


def build_caa(rom_size: int, code_before: int) -> bytes:
    footer = bytearray(0x360)
    put_u32(footer, 0x04, rom_size)
    put_u32(footer, 0x08, SYNTH_SAVE)
    put_u16(footer, 0x0C, 0xFFFF)
    put_u16(footer, 0x0E, SYNTH_SLEEP)
    footer[0x24 : 0x24 + 0x300] = build_lut()
    put_u32(footer, 0x20, SYNTH_GHOST)
    put_u32(footer, 0x330, 0)
    put_u32(footer, 0x334, 0)
    put_u32(footer, 0x338, rom_size)
    put_u32(footer, 0x340, 1)
    put_u32(footer, 0x344, code_before)
    put_u32(footer, 0x348, 0x324)
    footer[0x350:0x354] = b".CAA"
    put_u32(footer, 0x354, 1)
    put_u32(footer, 0x358, code_before + 0x330)
    put_u32(footer, 0x35C, 2 << 4)
    return bytes(footer)


def build_smdh(short: str = "KGB TEST", long_title: str = "Kernel GBA Boy") -> bytes:
    smdh = bytearray(0x36C0)
    smdh[0:4] = b"SMDH"
    for idx in (0, 1):
        base = 0x8 + idx * 0x200
        _write_utf16(smdh, base, 0x80, short)
        _write_utf16(smdh, base + 0x80, 0x100, long_title)
        _write_utf16(smdh, base + 0x180, 0x80, "KGB ARCHIVES")
    smdh[0x24C0 : 0x24C0 + 0x1200] = encode_rgb565_icon(synthetic_icon_rgba(), 48)
    return bytes(smdh)


def build_synthetic_cia() -> bytes:
    rom = build_synthetic_rom()
    preamble = bytearray(SYNTH_PREAMBLE)
    preamble[0:13] = b"AGB_FIRM BOOT"
    code_before = len(preamble) + len(rom)
    footer = build_caa(len(rom), code_before)
    code = preamble + rom + footer
    smdh = build_smdh()
    code_aligned = align_up(len(code), 0x200)
    exefs_body = code_aligned + len(smdh)
    exefs_total = align_up(0x200 + exefs_body, 0x200)
    exheader = bytearray(0x800)
    exheader[0:6] = b"KgbApp"
    ncch_head = 0x200
    exefs_media = (ncch_head + len(exheader)) // 0x200
    ncch_size = ncch_head + len(exheader) + exefs_total
    header_size, cert_size, ticket_size, tmd_size = 0x2020, 0x40, 0x40, 0x40
    ncch_off = align64(header_size) + cert_size + ticket_size + tmd_size
    file = bytearray(ncch_off + ncch_size)
    put_u32(file, 0x00, header_size)
    put_u32(file, 0x08, cert_size)
    put_u32(file, 0x0C, ticket_size)
    put_u32(file, 0x10, tmd_size)
    put_u32(file, 0x18, ncch_size)
    file[0x20] = 0x80
    file[align64(header_size) : align64(header_size) + 4] = b"CERT"
    file[align64(header_size) + cert_size : align64(header_size) + cert_size + 4] = b"TICK"
    base_tmd = align64(header_size) + cert_size + ticket_size
    file[base_tmd : base_tmd + 4] = b"TMD!"
    ncch = ncch_off
    file[ncch + 0x100 : ncch + 0x104] = b"NCCH"
    put_u32(file, ncch + 0x104, ncch_size // 0x200)
    put_u32(file, ncch + 0x108, 0x004B4742)
    put_u32(file, ncch + 0x10C, 0x0004800F)
    file[ncch + 0x110 : ncch + 0x112] = b"01"
    put_u32(file, ncch + 0x118, 0x004B4742)
    put_u32(file, ncch + 0x11C, 0x0004800F)
    file[ncch + 0x150 : ncch + 0x15A] = b"CTR-P-KGBE"
    put_u32(file, ncch + 0x180, 0x400)
    file[ncch + 0x18D] = 0x02
    file[ncch + 0x18F] = 0x04
    put_u32(file, ncch + 0x1A0, exefs_media)
    put_u32(file, ncch + 0x1A4, exefs_total // 0x200)
    put_u32(file, ncch + 0x1A8, 1)
    file[ncch + ncch_head : ncch + ncch_head + len(exheader)] = exheader
    exefs = ncch + ncch_head + len(exheader)
    file[exefs : exefs + 5] = b".code"
    put_u32(file, exefs + 8, 0)
    put_u32(file, exefs + 12, len(code))
    file[exefs + 16 : exefs + 20] = b"icon"
    put_u32(file, exefs + 24, code_aligned)
    put_u32(file, exefs + 28, len(smdh))
    file[exefs + 0x200 : exefs + 0x200 + len(code)] = code
    file[exefs + 0x200 + code_aligned : exefs + 0x200 + code_aligned + len(smdh)] = smdh
    return bytes(file)


def build_synthetic_gb_cia(cgb: bool = False) -> bytes:
    rom = build_synthetic_gb_rom(cgb)
    entry_name = "rom.gbc" if cgb else "rom.gb"
    name_len = len(entry_name) * 2
    dir_meta = bytearray(0x18)
    for off in (0x00, 0x04, 0x08, 0x10):
        put_u32(dir_meta, off, 0xFFFFFFFF)
    file_meta = bytearray(align_up(0x20 + name_len, 4))
    put_u32(file_meta, 0x04, 0xFFFFFFFF)
    put_u32(file_meta, 0x10, len(rom))
    put_u32(file_meta, 0x18, 0xFFFFFFFF)
    put_u32(file_meta, 0x1C, name_len)
    _write_utf16(file_meta, 0x20, name_len, entry_name)

    dir_hash_off = 0x28
    dir_meta_off = dir_hash_off + 0x10
    file_hash_off = dir_meta_off + len(dir_meta)
    file_meta_off = file_hash_off + 0x10
    file_data_off = align_up(file_meta_off + len(file_meta), 0x10)
    l3 = bytearray(file_data_off + len(rom))
    put_u32(l3, 0x00, 0x28)
    put_u32(l3, 0x04, dir_hash_off)
    put_u32(l3, 0x08, 0x10)
    put_u32(l3, 0x0C, dir_meta_off)
    put_u32(l3, 0x10, len(dir_meta))
    put_u32(l3, 0x14, file_hash_off)
    put_u32(l3, 0x18, 0x10)
    put_u32(l3, 0x1C, file_meta_off)
    put_u32(l3, 0x20, len(file_meta))
    put_u32(l3, 0x24, file_data_off)
    l3[dir_meta_off : dir_meta_off + len(dir_meta)] = dir_meta
    l3[file_meta_off : file_meta_off + len(file_meta)] = file_meta
    l3[file_data_off : file_data_off + len(rom)] = rom

    ivfc_off = 0x1000
    romfs_total = align_up(ivfc_off + len(l3), 0x200)
    romfs = bytearray(romfs_total)
    romfs[0:4] = b"IVFC"
    put_u32(romfs, 0x04, 0x10000)
    put_u32(romfs, 0x08, 0x20)
    put_u32(romfs, 0x3C, ivfc_off)
    put_u32(romfs, 0x44, len(l3))
    put_u32(romfs, 0x4C, 12)
    romfs[ivfc_off : ivfc_off + len(l3)] = l3

    smdh = build_smdh("KGB GBC TEST" if cgb else "KGB GB TEST", "Kernel Game Boy Color" if cgb else "Kernel Game Boy")
    exefs_total = align_up(0x200 + len(smdh), 0x200)
    exheader = bytearray(0x800)
    exheader[0:5] = b"KgbGb"
    ncch_head = 0x200
    exefs_media = (ncch_head + len(exheader)) // 0x200
    romfs_media = exefs_media + exefs_total // 0x200
    ncch_size = ncch_head + len(exheader) + exefs_total + romfs_total
    header_size, cert_size, ticket_size, tmd_size = 0x2020, 0x40, 0x40, 0x40
    ncch_off = align64(header_size) + cert_size + ticket_size + tmd_size
    file = bytearray(ncch_off + ncch_size)
    put_u32(file, 0x00, header_size)
    put_u32(file, 0x08, cert_size)
    put_u32(file, 0x0C, ticket_size)
    put_u32(file, 0x10, tmd_size)
    put_u32(file, 0x18, ncch_size)
    file[0x20] = 0x80
    file[align64(header_size) : align64(header_size) + 4] = b"CERT"
    file[align64(header_size) + cert_size : align64(header_size) + cert_size + 4] = b"TICK"
    file[align64(header_size) + cert_size + ticket_size : align64(header_size) + cert_size + ticket_size + 4] = b"TMD!"

    ncch = ncch_off
    file[ncch + 0x100 : ncch + 0x104] = b"NCCH"
    put_u32(file, ncch + 0x104, ncch_size // 0x200)
    title_lo = 0x004B4743 if cgb else 0x004B4744
    put_u32(file, ncch + 0x108, title_lo)
    put_u32(file, ncch + 0x10C, 0x00040000)
    file[ncch + 0x110 : ncch + 0x112] = b"01"
    put_u32(file, ncch + 0x118, title_lo)
    put_u32(file, ncch + 0x11C, 0x00040000)
    file[ncch + 0x150 : ncch + 0x15A] = b"CTR-P-QGBC" if cgb else b"CTR-P-RDMG"
    put_u32(file, ncch + 0x180, 0x400)
    file[ncch + 0x18D] = 0x02
    file[ncch + 0x18F] = 0x04
    put_u32(file, ncch + 0x1A0, exefs_media)
    put_u32(file, ncch + 0x1A4, exefs_total // 0x200)
    put_u32(file, ncch + 0x1A8, 1)
    put_u32(file, ncch + 0x1B0, romfs_media)
    put_u32(file, ncch + 0x1B4, romfs_total // 0x200)
    put_u32(file, ncch + 0x1B8, 1)
    file[ncch + ncch_head : ncch + ncch_head + len(exheader)] = exheader
    exefs = ncch + ncch_head + len(exheader)
    file[exefs : exefs + 4] = b"icon"
    put_u32(file, exefs + 12, len(smdh))
    file[exefs + 0x200 : exefs + 0x200 + len(smdh)] = smdh
    file[ncch + romfs_media * 0x200 : ncch + romfs_media * 0x200 + len(romfs)] = romfs
    return bytes(file)


def public_report(info: dict) -> dict:
    return {
        "tool": "KGB",
        "system": info["system"],
        "rom_source": info["rom_source"],
        "romfs_path": info["romfs_path"],
        "title_id": info["title_id"],
        "product_code": info["product_code"],
        "encrypted": info["encrypted"],
        "code_compressed": info["code_compressed"],
        "decompressed": info["decompressed"],
        "preamble_bytes": info["preamble_bytes"],
        "warnings": info["warnings"],
        "offsets": info["offsets"],
        "gba": {k: v for k, v in info["gba"].items()} if info["gba"] else None,
        "gb": {k: v for k, v in info["gb"].items()} if info["gb"] else None,
        "caa": info["caa"],
        "smdh": info["smdh"],
    }


def extract_cia(path: Path, data: bytes, out_dir: Path, trim: bool, pack_nds: bool) -> None:
    info = parse_cia(data)
    ext = info["system"]
    rom = trim_ff(info["rom"]) if (trim and ext == "gba") else info["rom"]
    if info["gba"]:
        info["gba"]["rom_size"] = len(info["rom"])
        info["gba"]["trimmed_trailing_ff"] = trim and len(rom) != len(info["rom"])
        info["gba"]["download_size"] = len(rom)
    elif info["gb"]:
        info["gb"]["rom_size"] = len(info["rom"])
        info["gb"]["download_size"] = len(rom)

    head = info["gba"] or info["gb"] or {}
    stem_title = sanitize(head.get("title") or (info["smdh"] or {}).get("short") or path.stem)
    stem_code = sanitize(head.get("game_code") or head.get("manufacturer_code") or info["product_code"] or "----")
    stem = f"{stem_title} [{stem_code}]" if stem_code and stem_code != "----" else stem_title

    out_dir.mkdir(parents=True, exist_ok=True)
    rom_path = out_dir / f"{stem}.{ext}"
    json_path = out_dir / f"{stem}.caa.json"
    rom_path.write_bytes(rom)
    report = public_report(info)
    json_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    bin_path = None
    if info["footer"]:
        bin_path = out_dir / f"{stem}.caa.bin"
        bin_path.write_bytes(info["footer"])
    png_path = None
    if info["icon"]:
        png_path = out_dir / f"{stem}.png"
        write_png(png_path, info["icon"], 48, 48)
    nds_path = None
    if pack_nds:
        nds_bytes = make_nds(
            rom,
            stem_title,
            stem_code if len(stem_code) == 4 else "KGBX",
            head.get("maker", "01"),
            head.get("version", 0),
            f"rom.{ext}",
        )
        nds_path = out_dir / f"{stem}.nds"
        nds_path.write_bytes(nds_bytes)

    hashes = rom_hashes(rom)
    print(f"system    {ext.upper()} ({info['rom_source']})")
    print(f"title     {stem_title} [{stem_code}]")
    print(f"title id  {info['title_id']}")
    print(f"preamble  {info['preamble_bytes']} bytes")
    print(f"rom       {len(rom)} bytes -> {rom_path}")
    print(f"crc32     {hashes['crc32']}   sha256 {hashes['sha256'][:16]}...")
    if info["caa"]:
        print(f"save      0x{info['caa']['save_type']:02X} {info['caa']['save_type_name']}  RTC {'yes' if info['caa']['rtc'] else 'no'}")
    elif info["gb"]:
        print(f"cart      {info['gb']['cartridge_type_name']}  RAM {info['gb']['ram_size']} bytes")
    print(f"metadata  {json_path}")
    if png_path:
        print(f"icon      {png_path}")
    if nds_path:
        print(f"nds       {nds_path}")
    for warning in info["warnings"]:
        print(f"warn      {warning}", file=sys.stderr)


def handle_nds(path: Path, data: bytes, out_dir: Path, extract_all: bool) -> None:
    info = parse_nds(data)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem_title = sanitize(info["title"] or path.stem)
    stem_code = sanitize(info["game_code"] or "----")
    stem = f"{stem_title} [{stem_code}]"
    print(f"nds       {info['title']} [{info['game_code']}]  files={len(info['files'])}")
    if info["banner_title"]:
        print(f"banner    {info['banner_title']}")
    if info["banner_icon"]:
        icon_path = out_dir / f"{stem}.png"
        write_png(icon_path, info["banner_icon"], 32, 32)
        print(f"icon      {icon_path}")
    if info["embedded"]:
        emb = info["embedded"]
        out_rom = out_dir / f"{stem}.{emb['system']}"
        out_rom.write_bytes(emb["rom"])
        print(f"extracted {emb['name']} ({len(emb['rom'])} bytes) -> {out_rom}")
    if extract_all:
        fs_dir = out_dir / f"{stem}_files"
        for f in info["files"]:
            target = (fs_dir / f["name"].lstrip("/")).resolve()
            if fs_dir.resolve() not in target.parents:
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data[f["start"] : f["start"] + f["size"]])
        print(f"nitrofs   extracted {len(info['files'])} files -> {fs_dir}")
    for warning in info["warnings"]:
        print(f"warn      {warning}", file=sys.stderr)


def handle_raw_rom(path: Path, data: bytes, out_dir: Path, pack_nds: bool) -> None:
    if len(data) >= 0xBE and data[0x04:0x14] == GBA_LOGO_16:
        ext = "gba"
        head = read_gba_header(data)
        title = head["title"] or path.stem
        code = head["game_code"] or "GBAX"
        maker = head["maker"] or "01"
    elif len(data) >= 0x150 and data[0x104:0x134] == GB_LOGO:
        head = read_gb_header(data, 0x100)
        ext = "gbc" if head["cgb_supported"] else "gb"
        title = head["title"] or path.stem
        code = head["manufacturer_code"] or ("GBC0" if ext == "gbc" else "DMG0")
        maker = "01"
    else:
        raise KgbError(f"Unrecognized ROM format: {path}")

    hashes = rom_hashes(data)
    print(f"rom       {title} [{code}]  .{ext}  {len(data)} bytes")
    print(f"crc32     {hashes['crc32']}  md5 {hashes['md5']}  sha1 {hashes['sha1']}")
    if pack_nds:
        out_dir.mkdir(parents=True, exist_ok=True)
        stem = f"{sanitize(title)} [{sanitize(code)}]"
        nds_bytes = make_nds(data, title, code, maker, head.get("version", 0), f"rom.{ext}")
        nds_path = out_dir / f"{stem}.nds"
        nds_path.write_bytes(nds_bytes)
        print(f"nds       {nds_path}")


def process_input(path: Path, out_dir: Path, trim: bool, pack_nds: bool, extract_all: bool) -> None:
    data = path.read_bytes()
    if len(data) >= 0x160 and data[0xC0 : 0xC0 + len(NDS_LOGO)] == NDS_LOGO:
        handle_nds(path, data, out_dir, extract_all)
    elif path.suffix.lower() in (".gba", ".agb", ".gb", ".gbc", ".sgb") or (
        len(data) >= 0x150 and (data[0x04:0x14] == GBA_LOGO_16 or data[0x104:0x134] == GB_LOGO)
    ):
        handle_raw_rom(path, data, out_dir, pack_nds)
    else:
        extract_cia(path, data, out_dir, trim, pack_nds)


def self_test() -> None:
    cia = build_synthetic_cia()
    info = parse_cia(cia)
    rom = build_synthetic_rom()
    assert info["rom"] == rom, "synthetic GBA ROM bytes diverged"
    assert info["system"] == "gba"
    assert info["preamble_bytes"] == SYNTH_PREAMBLE
    assert info["gba"]["game_code"] == "KGBE"
    assert info["gba"]["checksum_ok"]
    assert info["caa"]["save_type"] == SYNTH_SAVE and info["caa"]["rtc"] is True
    assert info["caa"]["lcd_ghosting"] == SYNTH_GHOST
    assert info["smdh"]["short"] == "KGB TEST"
    assert info["icon"][0] > 180
    assert len(trim_ff(rom)) < len(rom)

    gb_cia = build_synthetic_gb_cia(False)
    gb_info = parse_cia(gb_cia)
    assert gb_info["system"] == "gb"
    assert gb_info["rom"] == build_synthetic_gb_rom(False), "synthetic GB ROM diverged"
    assert gb_info["gb"]["checksum_ok"]

    gbc_cia = build_synthetic_gb_cia(True)
    gbc_info = parse_cia(gbc_cia)
    assert gbc_info["system"] == "gbc"
    assert gbc_info["rom"] == build_synthetic_gb_rom(True), "synthetic GBC ROM diverged"

    nds = _pack_nds_carrier(rom, "KGB DOSSIER", "KGBE", "K1", 0, "rom.gba")
    nds_info = parse_nds(nds)
    assert nds_info["header_crc_ok"] and nds_info["logo_crc_ok"]
    assert nds_info["embedded"] and nds_info["embedded"]["rom"] == rom
    assert nds_info["banner_icon"] and nds_info["banner_icon"][3] == 255

    blob = blz_compress_literals(b"KGB!" * 64)
    assert blz_decompress(blob) == b"KGB!" * 64
    print("kgb.py self-test ok")


def blz_compress_literals(data: bytes) -> bytes:
    """Backward-LZ compressor used by --self-test. Literals and 3..18-byte matches."""
    tokens: list[tuple] = []
    pos = len(data)
    while pos > 0:
        best_len = 0
        best_disp = 0
        max_len = min(18, pos)
        if max_len >= 3:
            max_disp = min(0xFFF + 3, len(data) - (pos - max_len))
            disp = 3
            while disp <= max_disp:
                length = 0
                while length < max_len:
                    src_i = pos - 1 - length
                    dst_i = src_i + disp
                    if dst_i >= len(data) or data[src_i] != data[dst_i]:
                        break
                    length += 1
                if length > best_len and length >= 3:
                    best_len = length
                    best_disp = disp
                disp += 1
        if best_len >= 3:
            tokens.append(("ref", best_len, best_disp))
            pos -= best_len
        else:
            tokens.append(("lit", data[pos - 1]))
            pos -= 1
    stream_rev = bytearray()
    i = 0
    while i < len(tokens):
        group = tokens[i : i + 8]
        i += 8
        flag = 0
        payload = bytearray()
        for bit, tok in enumerate(group):
            if tok[0] == "ref":
                flag |= 0x80 >> bit
                length, disp = tok[1], tok[2]
                disp_enc = disp - 3
                b1 = ((length - 3) << 4) | ((disp_enc >> 8) & 0xF)
                b2 = disp_enc & 0xFF
                payload.append(b1)
                payload.append(b2)
            else:
                payload.append(tok[1])
        stream_rev.append(flag)
        stream_rev.extend(payload)
    stream = bytes(reversed(stream_rev))
    footer_size = 8
    compressed_size = len(stream) + footer_size
    if compressed_size > len(data) or compressed_size > 0xFFFFFF:
        raise KgbError("self-test payload did not shrink under BLZ")
    word = (footer_size << 24) | compressed_size
    addl = len(data) - compressed_size
    return stream + struct.pack("<II", word, addl)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="kgb.py",
        description="Extract GBA/GB/GBC ROMs from 3DS VC .cia/.cxi, inspect .nds files, or pack them into .nds files.",
    )
    parser.add_argument("inputs", nargs="*", type=Path, help="input .cia / .cxi / .nds / .gba / .gb / .gbc file(s)")
    parser.add_argument("-o", "--out", type=Path, default=Path("."), help="output directory")
    parser.add_argument("--trim-ff", action="store_true", help="drop trailing 0xFF padding from GBA ROMs")
    parser.add_argument("--pack-nds", action="store_true", help="also build a .nds: playable for GB/GBC games, storage only for GBA games")
    parser.add_argument("--extract-all", action="store_true", help="extract all NitroFS files when inspecting a .nds ROM")
    parser.add_argument("--synth", type=Path, help="write a synthetic GBA test CIA and exit")
    parser.add_argument("--synth-gb", type=Path, help="write a synthetic GB RomFS test CIA and exit")
    parser.add_argument("--self-test", action="store_true", help="run built-in synthetic round-trip tests")
    args = parser.parse_args(argv)
    try:
        if args.self_test:
            self_test()
            return 0
        if args.synth:
            args.synth.write_bytes(build_synthetic_cia())
            print(f"wrote {args.synth} ({args.synth.stat().st_size} bytes)")
            return 0
        if args.synth_gb:
            args.synth_gb.write_bytes(build_synthetic_gb_cia())
            print(f"wrote {args.synth_gb} ({args.synth_gb.stat().st_size} bytes)")
            return 0
        if not args.inputs:
            parser.print_help()
            return 2
        for path in args.inputs:
            process_input(path, args.out, args.trim_ff, args.pack_nds, args.extract_all)
        return 0
    except KgbError as exc:
        print(f"kgb: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
