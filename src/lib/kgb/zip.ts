import { crc32 } from "./hash.ts";
import { KgbError } from "./types.ts";

const MAX_ZIP_BYTES = 0xffffffff;
const MAX_ENTRIES = 0xffff;
const UTF8_NAMES = 0x0800;
/** 1980-01-01, the earliest date ZIP can hold. A fixed date keeps archives reproducible. */
const DOS_DATE = 0x0021;

type Entry = { name: Uint8Array; crc: number; size: number; offset: number };

/**
 * Writes uncompressed ZIP archives. ROMs barely shrink, so storing them is much faster, and the
 * parts go straight into a Blob without being copied into one huge buffer.
 */
export class ZipBuilder {
  private readonly parts: Uint8Array<ArrayBuffer>[] = [];
  private readonly entries: Entry[] = [];
  private readonly names = new Set<string>();
  private offset = 0;

  get count(): number {
    return this.entries.length;
  }

  add(name: string, data: Uint8Array) {
    const encoded = new TextEncoder().encode(this.uniqueName(name));
    const size = data.length;
    if (
      this.entries.length >= MAX_ENTRIES ||
      this.offset + size + encoded.length * 2 + 200 > MAX_ZIP_BYTES
    ) {
      throw new KgbError(
        "That is more than one ZIP can hold (4 GB). Download fewer games at once.",
      );
    }
    const crc = parseInt(crc32(data), 16) >>> 0;
    const header = new Uint8Array(30 + encoded.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, UTF8_NAMES, true);
    view.setUint16(12, DOS_DATE, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, encoded.length, true);
    header.set(encoded, 30);
    this.entries.push({ name: encoded, crc, size, offset: this.offset });
    this.parts.push(header, data as Uint8Array<ArrayBuffer>);
    this.offset += header.length + size;
  }

  finish(): Blob {
    const directory = this.entries.map((entry) => {
      const record = new Uint8Array(46 + entry.name.length);
      const view = new DataView(record.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, UTF8_NAMES, true);
      view.setUint16(14, DOS_DATE, true);
      view.setUint32(16, entry.crc, true);
      view.setUint32(20, entry.size, true);
      view.setUint32(24, entry.size, true);
      view.setUint16(28, entry.name.length, true);
      view.setUint32(42, entry.offset, true);
      record.set(entry.name, 46);
      return record;
    });
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, this.entries.length, true);
    view.setUint16(10, this.entries.length, true);
    view.setUint32(
      12,
      directory.reduce((sum, record) => sum + record.length, 0),
      true,
    );
    view.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...directory, end], { type: "application/zip" });
  }

  /** Two games can share a title and code, so repeats become "name (2).gba". */
  private uniqueName(name: string): string {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let n = 2; this.names.has(candidate.toLowerCase()); n++) {
      candidate = `${stem} (${n})${extension}`;
    }
    this.names.add(candidate.toLowerCase());
    return candidate;
  }
}
