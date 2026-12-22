import { formatBytes } from "./format.ts";
import { KgbError, type RomSystem } from "./types.ts";

/** Cartridge save sizes, without the clock bytes some emulators add at the end. */
const SAVE_SIZES = {
  gba: [512, 8192, 32768, 65536, 131072],
  gb: [512, 2048, 8192, 32768, 65536, 131072],
};
/** Clock data appended by emulators: 16 bytes for GBA, 44 or 48 for Game Boy. */
const CLOCK_SIZES = { gba: [0, 16], gb: [0, 44, 48] };

const DUMP_HEADER = 0x200;

export type SaveFile = { data: Uint8Array; from3ds: boolean };

/**
 * Accepts a plain `.sav` or the save partition GodMode9 copies from a 3DS, which holds the same
 * bytes behind a 0x200-byte ".SAV" header. The slot after the save is padding or stale data.
 */
export function readSaveFile(bytes: Uint8Array, system: RomSystem): SaveFile {
  const family = system === "gba" ? "gba" : "gb";
  const from3ds =
    bytes.length > DUMP_HEADER &&
    bytes[0] === 0x2e &&
    bytes[1] === 0x53 &&
    bytes[2] === 0x41 &&
    bytes[3] === 0x56;

  if (from3ds) {
    if (family !== "gba") {
      throw new KgbError("That 3DS save dump belongs to a GBA game, not a Game Boy game.");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const start = view.getUint32(0x50, true);
    const size = view.getUint32(0x54, true);
    if (start !== DUMP_HEADER || !SAVE_SIZES.gba.includes(size) || start + size > bytes.length) {
      throw new KgbError("That 3DS save dump is damaged or incomplete.");
    }
    const data = bytes.slice(start, start + size);
    // The 3DS stores EEPROM saves with every 8-byte block reversed.
    if (size <= 8192) {
      for (let block = 0; block < size; block += 8) data.subarray(block, block + 8).reverse();
    }
    return { data, from3ds };
  }

  const known = SAVE_SIZES[family].some((size) =>
    CLOCK_SIZES[family].some((clock) => size + clock === bytes.length),
  );
  if (!known) {
    throw new KgbError(
      `That doesn’t look like a ${family === "gba" ? "GBA" : "Game Boy"} save. It is ${formatBytes(bytes.length)}, which no cartridge uses.`,
    );
  }
  return { data: bytes.slice(), from3ds };
}
