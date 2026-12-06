import { findGbRom, matchGbLogo, readGbHeader, verifyGbChecksum, type GbHeader } from "./gb.ts";

function u32(data: Uint8Array, off: number): number {
  return (
    (data[off]! | (data[off + 1]! << 8) | (data[off + 2]! << 16) | (data[off + 3]! << 24)) >>> 0
  );
}

function alignUp(n: number, a: number): number {
  return (n + a - 1) & ~(a - 1);
}

export type ExtractedGbRom = {
  rom: Uint8Array;
  header: GbHeader;
  source: "romfs-file" | "romfs-scan";
  path?: string;
};

function findLevel3Candidates(data: Uint8Array, romfsOffset: number, romfsEnd: number): number[] {
  const candidates: number[] = [];
  const pushIfValid = (off: number) => {
    if (off >= romfsOffset && off + 0x28 <= romfsEnd && u32(data, off) === 0x28) {
      if (!candidates.includes(off)) candidates.push(off);
    }
  };

  if (
    romfsOffset + 0x5c <= romfsEnd &&
    data[romfsOffset] === 0x49 &&
    data[romfsOffset + 1] === 0x56 &&
    data[romfsOffset + 2] === 0x46 &&
    data[romfsOffset + 3] === 0x43
  ) {
    // 3DS IVFC Level 3 begins after the IVFC header + master hash table aligned to Level 3 block size.
    const masterHashSize = u32(data, romfsOffset + 0x08);
    const l3BlockShift = u32(data, romfsOffset + 0x4c);
    if (l3BlockShift >= 9 && l3BlockShift <= 20) {
      const blockSize = 1 << l3BlockShift;
      pushIfValid(romfsOffset + alignUp(0x5c + masterHashSize, blockSize));
    }
    // Also check logical offset field if a tool packed Level 3 directly there.
    const l3LogicalLo = u32(data, romfsOffset + 0x3c);
    const l3LogicalHi = u32(data, romfsOffset + 0x40);
    if (l3LogicalHi === 0 && l3LogicalLo > 0 && l3LogicalLo < romfsEnd - romfsOffset) {
      pushIfValid(romfsOffset + l3LogicalLo);
    }
  }

  pushIfValid(romfsOffset);
  pushIfValid(romfsOffset + 0x1000);
  return candidates;
}

/**
 * Extract a Game Boy / Game Boy Color ROM from the RomFS partition of a 3DS NCCH container.
 */
export function extractGbRomFromRomfs(
  data: Uint8Array,
  ncchOffset: number,
  romfsMedia: number,
  romfsSizeMedia = 0,
): ExtractedGbRom | null {
  if (romfsMedia <= 0) return null;
  const romfsOffset = ncchOffset + romfsMedia * 0x200;
  if (romfsOffset >= data.length) return null;
  const romfsEnd =
    romfsSizeMedia > 0 ? Math.min(data.length, romfsOffset + romfsSizeMedia * 0x200) : data.length;

  for (const l3 of findLevel3Candidates(data, romfsOffset, romfsEnd)) {
    const headerLen = u32(data, l3 + 0x00);
    const fileMetaOff = u32(data, l3 + 0x1c);
    const fileMetaLen = u32(data, l3 + 0x20);
    const fileDataOff = u32(data, l3 + 0x24);

    if (headerLen < 0x28 || fileMetaLen === 0 || fileDataOff === 0) continue;
    const metaStart = l3 + fileMetaOff;
    const metaEnd = Math.min(romfsEnd, metaStart + fileMetaLen);
    const dataBase = l3 + fileDataOff;
    if (metaStart >= romfsEnd || dataBase >= romfsEnd) continue;

    let p = metaStart;
    while (p + 0x20 <= metaEnd) {
      const dataOffLo = u32(data, p + 0x08);
      const dataOffHi = u32(data, p + 0x0c);
      const dataSizeLo = u32(data, p + 0x10);
      const dataSizeHi = u32(data, p + 0x14);
      const nameLen = u32(data, p + 0x1c);

      const dataOff = dataOffHi === 0 ? dataOffLo : dataOffHi * 0x100000000 + dataOffLo;
      const dataSize = dataSizeHi === 0 ? dataSizeLo : dataSizeHi * 0x100000000 + dataSizeLo;

      if (nameLen > 0 && nameLen <= 512 && p + 0x20 + nameLen <= metaEnd) {
        let name = "";
        for (let i = 0; i < nameLen; i += 2) {
          const code = data[p + 0x20 + i]! | (data[p + 0x20 + i + 1]! << 8);
          if (code === 0) break;
          name += String.fromCharCode(code);
        }

        if (dataSize >= 0x150 && dataBase + dataOff + dataSize <= romfsEnd) {
          const candidate = data.subarray(dataBase + dataOff, dataBase + dataOff + dataSize);
          if (matchGbLogo(candidate, 0x104) && verifyGbChecksum(candidate, 0x100)) {
            const header = readGbHeader(candidate, 0x100);
            const exactSize =
              header.romSizeBytes > 0 && header.romSizeBytes <= candidate.length
                ? header.romSizeBytes
                : candidate.length;
            return {
              rom: candidate.slice(0, exactSize),
              header,
              source: "romfs-file",
              path: name,
            };
          }
        }
      }

      const entrySize = (0x20 + nameLen + 3) & ~3;
      if (entrySize <= 0x20 && nameLen === 0) {
        p += 0x20;
      } else if (entrySize <= 0) {
        break;
      } else {
        p += entrySize;
      }
    }
  }

  // Fallback: scan the bounded RomFS slice for a valid GB/GBC cartridge signature.
  const romfsSlice = data.subarray(romfsOffset, romfsEnd);
  const found = findGbRom(romfsSlice);
  if (found) {
    return {
      rom: romfsSlice.slice(found.start, found.start + found.size),
      header: found.header,
      source: "romfs-scan",
    };
  }

  return null;
}
