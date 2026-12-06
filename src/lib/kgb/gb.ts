import { asciiField } from "./format.ts";

/** 48-byte Nintendo logo required at Game Boy cartridge header 0x0104..0x0133. */
export const GB_LOGO = Uint8Array.of(
  0xce,
  0xed,
  0x66,
  0x66,
  0xcc,
  0x0d,
  0x00,
  0x0b,
  0x03,
  0x73,
  0x00,
  0x83,
  0x00,
  0x0c,
  0x00,
  0x0d,
  0x00,
  0x08,
  0x11,
  0x1f,
  0x88,
  0x89,
  0x00,
  0x0e,
  0xdc,
  0xcc,
  0x6e,
  0xe6,
  0xdd,
  0xdd,
  0xd9,
  0x99,
  0xbb,
  0xbb,
  0x67,
  0x63,
  0x6e,
  0x0e,
  0xec,
  0xcc,
  0xdd,
  0xdc,
  0x99,
  0x9f,
  0xbb,
  0xb9,
  0x33,
  0x3e,
);

const CART_TYPES: Record<number, string> = {
  0x00: "ROM ONLY",
  0x01: "MBC1",
  0x02: "MBC1+RAM",
  0x03: "MBC1+RAM+BATTERY",
  0x05: "MBC2",
  0x06: "MBC2+BATTERY",
  0x08: "ROM+RAM",
  0x09: "ROM+RAM+BATTERY",
  0x0b: "MMM01",
  0x0c: "MMM01+RAM",
  0x0d: "MMM01+RAM+BATTERY",
  0x0f: "MBC3+TIMER+BATTERY",
  0x10: "MBC3+TIMER+RAM+BATTERY",
  0x11: "MBC3",
  0x12: "MBC3+RAM",
  0x13: "MBC3+RAM+BATTERY",
  0x19: "MBC5",
  0x1a: "MBC5+RAM",
  0x1b: "MBC5+RAM+BATTERY",
  0x1c: "MBC5+RUMBLE",
  0x1d: "MBC5+RUMBLE+RAM",
  0x1e: "MBC5+RUMBLE+RAM+BATTERY",
  0x20: "MBC6",
  0x22: "MBC7+SENSOR+RUMBLE+RAM+BATTERY",
  0xfc: "POCKET CAMERA",
  0xfd: "BANDAI TAMA5",
  0xfe: "HuC3",
  0xff: "HuC1+RAM+BATTERY",
};

const RAM_SIZES: Record<number, number> = {
  0x00: 0,
  0x01: 2 * 1024,
  0x02: 8 * 1024,
  0x03: 32 * 1024,
  0x04: 128 * 1024,
  0x05: 64 * 1024,
};

export type GbHeader = {
  title: string;
  manufacturerCode: string;
  cgbFlag: number;
  cgbSupported: boolean;
  cgbOnly: boolean;
  newLicensee: string;
  sgbFlag: number;
  cartridgeType: number;
  cartridgeTypeName: string;
  romSizeCode: number;
  romSizeBytes: number;
  ramSizeCode: number;
  ramSizeBytes: number;
  destinationCode: number;
  destination: string;
  oldLicensee: number;
  version: number;
  headerChecksum: number;
  checksumOk: boolean;
  globalChecksum: number;
  globalChecksumOk: boolean;
  logoOk: boolean;
};

export function matchGbLogo(bytes: Uint8Array, offset = 0x104): boolean {
  if (bytes.length < offset + GB_LOGO.length) return false;
  for (let i = 0; i < GB_LOGO.length; i++) {
    if (bytes[offset + i] !== GB_LOGO[i]) return false;
  }
  return true;
}

export function gbHeaderChecksum(bytes: Uint8Array, headerOffset = 0x100): number {
  let chk = 0;
  for (let i = headerOffset + 0x34; i <= headerOffset + 0x4c; i++) {
    chk = (chk - (bytes[i] ?? 0) - 1) & 0xff;
  }
  return chk;
}

export function verifyGbChecksum(bytes: Uint8Array, headerOffset = 0x100): boolean {
  if (bytes.length < headerOffset + 0x50) return false;
  return gbHeaderChecksum(bytes, headerOffset) === (bytes[headerOffset + 0x4d] ?? -1);
}

export function computeGbGlobalChecksum(bytes: Uint8Array, headerOffset = 0x100): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (i === headerOffset + 0x4e || i === headerOffset + 0x4f) continue;
    sum = (sum + bytes[i]!) & 0xffff;
  }
  return sum;
}

export function gbRomSizeBytes(code: number): number {
  if (code <= 0x08) return 32 * 1024 * (1 << code);
  if (code === 0x52) return 72 * 16 * 1024;
  if (code === 0x53) return 80 * 16 * 1024;
  if (code === 0x54) return 96 * 16 * 1024;
  return 0;
}

export function readGbHeader(bytes: Uint8Array, headerOffset = 0x100): GbHeader {
  const logoOk = matchGbLogo(bytes, headerOffset + 0x04);
  const cgbFlag = bytes[headerOffset + 0x43] ?? 0;
  const cgbOnly = cgbFlag === 0xc0;
  const cgbSupported = cgbFlag === 0x80 || cgbOnly;
  const titleLen = cgbSupported ? 11 : 15;
  const title = asciiField(bytes, headerOffset + 0x34, titleLen);
  const manufacturerCode = cgbSupported ? asciiField(bytes, headerOffset + 0x3f, 4) : "";
  const newLicensee = asciiField(bytes, headerOffset + 0x44, 2);
  const sgbFlag = bytes[headerOffset + 0x46] ?? 0;
  const cartridgeType = bytes[headerOffset + 0x47] ?? 0;
  const romSizeCode = bytes[headerOffset + 0x48] ?? 0;
  const romSizeBytes = gbRomSizeBytes(romSizeCode);
  const ramSizeCode = bytes[headerOffset + 0x49] ?? 0;
  const ramSizeBytes = RAM_SIZES[ramSizeCode] ?? 0;
  const destinationCode = bytes[headerOffset + 0x4a] ?? 0;
  const oldLicensee = bytes[headerOffset + 0x4b] ?? 0;
  const version = bytes[headerOffset + 0x4c] ?? 0;
  const headerChecksum = bytes[headerOffset + 0x4d] ?? 0;
  const checksumOk = verifyGbChecksum(bytes, headerOffset);
  const storedGlobal =
    bytes.length >= headerOffset + 0x50
      ? ((bytes[headerOffset + 0x4e]! << 8) | bytes[headerOffset + 0x4f]!) & 0xffff
      : 0;
  const computedGlobal = computeGbGlobalChecksum(bytes, headerOffset);

  return {
    title,
    manufacturerCode,
    cgbFlag,
    cgbSupported,
    cgbOnly,
    newLicensee,
    sgbFlag,
    cartridgeType,
    cartridgeTypeName:
      CART_TYPES[cartridgeType] ?? `Unknown (0x${cartridgeType.toString(16).padStart(2, "0")})`,
    romSizeCode,
    romSizeBytes,
    ramSizeCode,
    ramSizeBytes,
    destinationCode,
    destination: destinationCode === 0 ? "Japan" : "Non-Japan",
    oldLicensee,
    version,
    headerChecksum,
    checksumOk,
    globalChecksum: storedGlobal,
    globalChecksumOk: bytes.length >= headerOffset + 0x50 && storedGlobal === computedGlobal,
    logoOk,
  };
}

export function looksLikeGb(bytes: Uint8Array): boolean {
  if (bytes.length < 0x150) return false;
  return matchGbLogo(bytes, 0x104) && verifyGbChecksum(bytes, 0x100);
}

/** Scan bytes for an authentic Game Boy / Game Boy Color ROM image. */
export function findGbRom(
  data: Uint8Array,
): { start: number; size: number; header: GbHeader } | null {
  for (let i = 0; i <= data.length - 0x150; i++) {
    if (data[i] !== 0xce || data[i + 1] !== 0xed || data[i + 2] !== 0x66 || data[i + 3] !== 0x66)
      continue;
    const start = i - 0x104;
    if (start < 0) continue;
    if (!matchGbLogo(data, i)) continue;
    if (!verifyGbChecksum(data, start + 0x100)) continue;
    const header = readGbHeader(data, start + 0x100);
    const size =
      header.romSizeBytes > 0 && start + header.romSizeBytes <= data.length
        ? header.romSizeBytes
        : data.length - start;
    return { start, size, header };
  }
  return null;
}
