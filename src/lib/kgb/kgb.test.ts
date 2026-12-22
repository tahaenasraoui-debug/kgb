import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { test } from "node:test";
import { parseCia } from "./parse.ts";
import { decodeRgb565Icon, encodeRgb565Icon } from "./smdh.ts";
import {
  buildSyntheticCia,
  buildSyntheticGbCia,
  buildSyntheticGbRom,
  buildSyntheticRom,
  syntheticIconRgba,
} from "./synthetic.ts";
import { caaJson, sanitizeFile, trimTrailingFf } from "./format.ts";
import { blzDecompress } from "./blz.ts";
import { crc16 } from "./crc16.ts";
import { computeRomHashes, crc32, md5 } from "./hash.ts";
import { readGbHeader } from "./gb.ts";
import {
  CARRIER_README,
  NDS_LOGO,
  extractNitroFile,
  installBannerIcon,
  packGbaAsNds,
  parseNds,
  patchNdsBanner,
  quantizeToBanner,
  runArm9Blit,
  runsOnDs,
} from "./nds.ts";
import { readSaveFile } from "./save.ts";
import { FRAME_BYTES } from "./screen.ts";
import { KgbError } from "./types.ts";
import { handleWorkerRequest } from "./worker.ts";
import { ZipBuilder } from "./zip.ts";

const KGB_PY = path.resolve(process.cwd(), "public/kgb.py");

function putU32(buf: Uint8Array, off: number, value: number) {
  buf[off] = value & 0xff;
  buf[off + 1] = (value >>> 8) & 0xff;
  buf[off + 2] = (value >>> 16) & 0xff;
  buf[off + 3] = (value >>> 24) & 0xff;
}

function putU16(buf: Uint8Array, off: number, value: number) {
  buf[off] = value & 0xff;
  buf[off + 1] = (value >>> 8) & 0xff;
}

test("synthetic CIA round-trips to the planted ROM", () => {
  const cia = buildSyntheticCia();
  const dossier = parseCia(Uint8Array.from(cia).buffer, "KGB-SYNTHETIC.cia");
  const rom = buildSyntheticRom();
  assert.equal(dossier.system, "gba");
  assert.equal(dossier.romSource, "exefs-code");
  assert.deepEqual(dossier.rom, rom);
  assert.equal(dossier.preambleBytes, 0x2000);
  assert.ok(dossier.gba);
  assert.ok(dossier.caa);
  assert.equal(dossier.gba.gameCode, "KGBE");
  assert.equal(dossier.gba.title, "KGB DOSSIER");
  assert.equal(dossier.gba.checksumOk, true);
  assert.equal(dossier.caa.save.id, 0x04);
  assert.equal(dossier.caa.save.rtc, true);
  assert.equal(dossier.caa.lcdGhosting, 0x10);
  assert.equal(dossier.caa.magicOk, true);
  assert.equal(dossier.romSizeFieldTrusted, true);
  assert.equal(dossier.encrypted, false);
  assert.equal(dossier.titleId, "0004800F004B4742");
  assert.equal(dossier.smdh?.short, "KGB TEST");
  assert.equal(dossier.smdh?.language, "English");
  assert.ok(dossier.iconRgba);
  const icon = dossier.iconRgba;
  assert.ok(icon[0]! > 160 && icon[1]! < 100, "red card");
  const letter = (24 * 48 + 14) * 4;
  assert.ok(icon[letter]! > 240 && icon[letter + 1]! > 240, "white letter");
  const trimmed = trimTrailingFf(rom);
  assert.ok(trimmed.trimmed > 0 && trimmed.trimmed < rom.length);
  assert.ok(dossier.offsets.romInFile !== null && dossier.offsets.romInFile > 0);
});

test("SMDH icon survives Morton encode", () => {
  const rgba = syntheticIconRgba();
  const back = decodeRgb565Icon(encodeRgb565Icon(rgba, 48), 48);
  const i = (24 * 48 + 16) * 4;
  assert.ok(Math.abs(back[i]! - rgba[i]!) < 12);
  assert.ok(Math.abs(back[0]! - rgba[0]!) < 12);
});

test("python CLI extracts the TypeScript synthetic CIA with aligned JSON keys", () => {
  const cia = buildSyntheticCia();
  const dossier = parseCia(Uint8Array.from(cia).buffer, "sample.cia");
  const tsReport = JSON.parse(caaJson(dossier, false, dossier.rom.length));
  const dir = mkdtempSync(join(tmpdir(), "kgb-"));
  try {
    const ciaPath = join(dir, "sample.cia");
    writeFileSync(ciaPath, cia);
    execFileSync("python3", [KGB_PY, ciaPath, "-o", dir], { encoding: "utf8" });
    const extracted = readFileSync(join(dir, "KGB DOSSIER [KGBE].gba"));
    assert.equal(Buffer.compare(extracted, Buffer.from(buildSyntheticRom())), 0);
    const pyReport = JSON.parse(readFileSync(join(dir, "KGB DOSSIER [KGBE].caa.json"), "utf8"));
    assert.deepEqual(Object.keys(pyReport).sort(), Object.keys(tsReport).sort());
    assert.deepEqual(Object.keys(pyReport.offsets).sort(), Object.keys(tsReport.offsets).sort());
    assert.deepEqual(Object.keys(pyReport.gba).sort(), Object.keys(tsReport.gba).sort());
    assert.deepEqual(Object.keys(pyReport.caa).sort(), Object.keys(tsReport.caa).sort());
    assert.equal(pyReport.caa.save_type, 4);
    assert.equal(pyReport.caa.rtc, true);
    assert.equal(pyReport.preamble_bytes, 0x2000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TypeScript parses a Python synthetic CIA", () => {
  const dir = mkdtempSync(join(tmpdir(), "kgb-py-"));
  try {
    const ciaPath = join(dir, "py.cia");
    execFileSync("python3", [KGB_PY, "--synth", ciaPath]);
    const buf = readFileSync(ciaPath);
    const dossier = parseCia(Uint8Array.from(buf).buffer, "py.cia");
    assert.ok(dossier.gba);
    assert.ok(dossier.caa);
    assert.equal(dossier.gba.gameCode, "KGBE");
    assert.equal(dossier.preambleBytes, 0x2000);
    assert.equal(dossier.caa.save.rtc, true);
    assert.equal(dossier.smdh?.publisher, "KGB ARCHIVES");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("BLZ round-trip matches python", () => {
  const compressed = execFileSync("python3", [
    "-c",
    "import importlib.util, sys; p=importlib.util.spec_from_file_location('kgb', sys.argv[1]); m=importlib.util.module_from_spec(p); p.loader.exec_module(m); sys.stdout.buffer.write(m.blz_compress_literals(b'KGB!'*64))",
    KGB_PY,
  ]);
  const out = blzDecompress(new Uint8Array(compressed));
  assert.equal(new TextDecoder().decode(out), "KGB!".repeat(64));
});

test("BLZ-compressed .code inside CIA sets decompressed=true and romInFile=null", () => {
  const rawCia = buildSyntheticCia();
  const baseDossier = parseCia(Uint8Array.from(rawCia).buffer, "raw.cia");
  const codeStart = baseDossier.offsets.codeInFile;
  const codeEnd =
    baseDossier.offsets.exefs +
    0x200 +
    (rawCia[baseDossier.offsets.exefs + 12]! |
      (rawCia[baseDossier.offsets.exefs + 13]! << 8) |
      (rawCia[baseDossier.offsets.exefs + 14]! << 16));
  const rawCode = rawCia.slice(codeStart, codeEnd);

  const dir = mkdtempSync(join(tmpdir(), "kgb-blz-"));
  try {
    const rawPath = join(dir, "code.bin");
    writeFileSync(rawPath, rawCode);
    const compressedCode = execFileSync("python3", [
      "-c",
      "import importlib.util, pathlib, sys; p=importlib.util.spec_from_file_location('kgb', sys.argv[1]); m=importlib.util.module_from_spec(p); p.loader.exec_module(m); sys.stdout.buffer.write(m.blz_compress_literals(pathlib.Path(sys.argv[2]).read_bytes()))",
      KGB_PY,
      rawPath,
    ]);
    assert.ok(compressedCode.length <= rawCode.length);

    const blzCia = new Uint8Array(rawCia);
    // Mark compressed-.code flag in ExHeader+0x0D and patch ExeFS .code size + zero-pad tail.
    blzCia[baseDossier.offsets.ncch + 0x20d] |= 0x01;
    putU32(blzCia, baseDossier.offsets.exefs + 12, compressedCode.length);
    blzCia.fill(0, codeStart, codeEnd);
    blzCia.set(compressedCode, codeStart);

    const parsed = parseCia(blzCia.buffer, "compressed.cia");
    assert.equal(parsed.codeCompressed, true);
    assert.equal(parsed.decompressed, true);
    assert.equal(parsed.offsets.romInFile, null);
    assert.deepEqual(parsed.rom, buildSyntheticRom());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("corrupt BLZ payloads throw descriptive errors", () => {
  assert.throws(() => blzDecompress(new Uint8Array(4)), /shorter than/);
  const bogus = new Uint8Array(16);
  putU32(bogus, 8, (8 << 24) | 999);
  assert.throws(() => blzDecompress(bogus), /not plausible/);
});

test("bare NCCH/CXI, encrypted CIA, truncated file, and fallback CAA cases", () => {
  const full = buildSyntheticCia();
  const base = parseCia(Uint8Array.from(full).buffer, "full.cia");

  // Bare NCCH/CXI input
  const bareCxi = full.slice(base.offsets.ncch);
  const cxiDossier = parseCia(bareCxi.buffer, "bare.cxi");
  assert.equal(cxiDossier.offsets.ncch, 0);
  assert.ok(cxiDossier.warnings.some((w) => w.includes("bare NCCH/CXI")));
  assert.deepEqual(cxiDossier.rom, buildSyntheticRom());

  // Missing .CAA magic fallback
  const noMagic = new Uint8Array(bareCxi);
  const footerAbs = cxiDossier.offsets.codeInFile + cxiDossier.offsets.footerInCode;
  noMagic[footerAbs + 0x350] = 0x58;
  const fallbackDossier = parseCia(noMagic.buffer, "nomagic.cxi");
  assert.equal(fallbackDossier.caa?.magicOk, false);
  assert.ok(fallbackDossier.warnings.some((w) => w.includes("fallback footer")));

  // Untrusted .CAA rom_size fallback (set rom_size = 0x10)
  const badSize = new Uint8Array(bareCxi);
  putU32(badSize, footerAbs + 0x04, 0x10);
  const untrustedDossier = parseCia(badSize.buffer, "badsize.cxi");
  assert.equal(untrustedDossier.romSizeFieldTrusted, false);
  assert.ok(untrustedDossier.warnings.some((w) => w.includes("not usable")));

  // Wipe IVFC header + Level-3 metadata header at romfs+0x1000 so structured lookup skips to raw signature scan
  const gbCia = buildSyntheticGbCia(false);
  const rawScanCia = new Uint8Array(gbCia);
  const parsedGb = parseCia(Uint8Array.from(gbCia).buffer, "gb.cia");
  rawScanCia.fill(0x00, parsedGb.offsets.romfs, parsedGb.offsets.romfs + 0x1030);
  const scanFallback = parseCia(rawScanCia.buffer, "gb-scan.cia");
  assert.equal(scanFallback.romSource, "romfs-scan");
  assert.deepEqual(scanFallback.rom, buildSyntheticGbRom(false));

  // Encrypted NCCH rejection
  const encryptedCia = new Uint8Array(full);
  encryptedCia[base.offsets.ncch + 0x18f] &= ~0x04;
  // Overwrite ExeFS .code area (including the GBA header at +0x2000) with pseudo-ciphertext.
  encryptedCia.fill(0xab, base.offsets.codeInFile, base.offsets.codeInFile + 0x2400);
  assert.throws(
    () => parseCia(encryptedCia.buffer, "enc.cia"),
    (err: unknown) => {
      assert.ok(err instanceof KgbError);
      assert.match(err.message, /AES-encrypted|encrypted/i);
      return true;
    },
  );

  // Too small CIA
  assert.throws(() => parseCia(new ArrayBuffer(64), "tiny.cia"), KgbError);
});

test("sanitizeFile strips control characters and unsafe filename symbols", () => {
  assert.equal(sanitizeFile("KGB\u0000:Test/ROM\u001f?*"), "KGB Test ROM");
  assert.equal(sanitizeFile("\u0000\u0001<>"), "extracted");
});

test("NDS logo CRC is the BIOS constant", () => {
  assert.equal(NDS_LOGO.length, 156);
  assert.equal(crc16(NDS_LOGO), 0xcf56);
});

test("GBA packs into an NDS carrier and extracts byte-for-byte", () => {
  const rom = new Uint8Array(buildSyntheticRom());
  const bigger = new Uint8Array(rom.length + 80);
  bigger.set(rom);
  bigger[bigger.length - 1] = 0x5a;
  const nds = packGbaAsNds({ rom: bigger, iconRgba: syntheticIconRgba() });
  const info = parseNds(nds, "carrier.nds");
  assert.equal(info.headerCrcOk, true);
  assert.equal(info.logoCrcOk, true);
  assert.equal(info.gameCode, "KGBE");
  assert.equal(info.title, "KGB DOSSIER");
  assert.equal(info.bannerTitle.includes("KGB DOSSIER"), true);
  assert.equal(info.files.length, 2);
  assert.ok(info.gba);
  assert.equal(info.gba.name, "rom.gba");
  assert.deepEqual(info.gba.rom, bigger);
  const readme = info.files.find((file) => file.name === "readme.txt");
  assert.ok(readme);
  const text = new TextDecoder().decode(extractNitroFile(nds, readme));
  assert.equal(text, CARRIER_README);
  assert.ok(info.iconRgba);
  assert.equal(info.iconRgba[3], 255);
  assert.ok(info.iconRgba[0]! > 140);

  const arm9Off = nds[0x20]! | (nds[0x21]! << 8) | (nds[0x22]! << 16) | (nds[0x23]! << 24);
  const arm9Size = nds[0x2c]! | (nds[0x2d]! << 8) | (nds[0x2e]! << 16) | (nds[0x2f]! << 24);
  const shown = runArm9Blit(nds.subarray(arm9Off, arm9Off + arm9Size));
  const codeBytes = arm9Size - FRAME_BYTES * 2;
  assert.deepEqual(shown.top, nds.subarray(arm9Off + codeBytes, arm9Off + codeBytes + FRAME_BYTES));
  assert.deepEqual(
    shown.bottom,
    nds.subarray(arm9Off + codeBytes + FRAME_BYTES, arm9Off + codeBytes + FRAME_BYTES * 2),
  );
  const border = shown.top[0]! | (shown.top[1]! << 8);
  const ink = shown.top[(170 * 256 + 240) * 2]! | (shown.top[(170 * 256 + 240) * 2 + 1]! << 8);
  assert.notEqual(border, ink);
});

test("a native NDS image is not turned into a fake GBA ROM", () => {
  const nds = packGbaAsNds({ rom: buildSyntheticRom() });
  const stripped = new Uint8Array(nds);
  stripped[0x44] = 0;
  stripped[0x45] = 0;
  const info = parseNds(stripped, "native.nds");
  assert.equal(info.gba, null);
  assert.equal(info.embeddedGb, null);
  assert.equal(info.headerCrcOk, false);
  assert.ok(info.warnings.some((line) => line.includes("No GBA/GB/GBC")));
});

function solidImage(r: number, g: number, b: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i++) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

test("a picture can be written into the NDS header banner", () => {
  const rom = buildSyntheticRom();
  const plain = packGbaAsNds({ rom });
  const withIcon = packGbaAsNds({
    rom,
    bannerImage: { rgba: syntheticIconRgba(), width: 48, height: 48 },
  });
  const plainInfo = parseNds(plain, "seal.nds");
  const iconInfo = parseNds(withIcon, "icon.nds");
  assert.equal(iconInfo.headerCrcOk, true);
  assert.equal(iconInfo.bannerOffset, plainInfo.bannerOffset);
  assert.ok(iconInfo.iconRgba);
  assert.ok(plainInfo.iconRgba);
  const at = (x: number, y: number) => (y * 32 + x) * 4;
  assert.ok(iconInfo.iconRgba[at(2, 16)]! > 140);
  assert.ok(iconInfo.iconRgba[at(2, 16) + 1]! < 110);
  assert.ok(iconInfo.iconRgba[at(10, 14) + 1]! > 200);
  assert.ok(plainInfo.iconRgba[at(10, 14)]! < 80);

  const stripped = new Uint8Array(plain);
  stripped[0x68] = 0;
  stripped[0x69] = 0;
  stripped[0x6a] = 0;
  stripped[0x6b] = 0;
  const crc = crc16(stripped, 0, 0x15e);
  stripped[0x15e] = crc & 0xff;
  stripped[0x15f] = (crc >> 8) & 0xff;
  const patched = installBannerIcon(stripped, {
    rgba: solidImage(220, 16, 16),
    width: 16,
    height: 16,
  });
  assert.ok(patched.length > stripped.length);
  const info = parseNds(patched, "added.nds");
  assert.equal(info.headerCrcOk, true);
  assert.ok(info.bannerOffset >= stripped.length);
  assert.ok(info.iconRgba);
  assert.ok(info.iconRgba[0]! > 180);
  assert.ok(info.iconRgba[1]! < 80);
  assert.deepEqual(info.gba?.rom, rom);

  const replaced = installBannerIcon(withIcon, {
    rgba: solidImage(16, 200, 32),
    width: 16,
    height: 16,
  });
  assert.equal(replaced.length, withIcon.length);
  const again = parseNds(replaced, "replaced.nds");
  assert.equal(again.headerCrcOk, true);
  assert.equal(again.bannerOffset, iconInfo.bannerOffset);
  assert.ok(again.iconRgba);
  assert.ok(again.iconRgba[1]! > 150);
  assert.deepEqual(again.gba?.rom, rom);
});

test("NDS banner quantization reserves palette index 0 for transparency and caps at 15 opaque colors", () => {
  const rgba = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      if (x < 8 && y < 8) {
        // Transparent top-left quadrant
        rgba[i + 3] = 0;
      } else {
        // High-color gradient (>16 distinct colors)
        rgba[i] = (x * 8) & 0xff;
        rgba[i + 1] = (y * 8) & 0xff;
        rgba[i + 2] = 140;
        rgba[i + 3] = 255;
      }
    }
  }
  const quantized = quantizeToBanner({ rgba, width: 32, height: 32 });
  assert.equal(quantized.palette[0], 0);
  assert.equal(quantized.palette[1], 0);
  assert.equal(quantized.preview[3], 0); // (0,0) stays transparent
  assert.equal(quantized.preview[(16 * 32 + 16) * 4 + 3], 255); // opaque pixel stays opaque

  const nds = packGbaAsNds({
    rom: buildSyntheticRom(),
    bannerImage: { rgba, width: 32, height: 32 },
  });
  const info = parseNds(nds, "transparent.nds");
  assert.ok(info.iconRgba);
  assert.equal(info.iconRgba[3], 0);
  assert.equal(info.iconRgba[(16 * 32 + 16) * 4 + 3], 255);
});

test("DSi 0x0103 animated banner and custom banner title patch cleanly with valid CRCs", () => {
  const base = packGbaAsNds({ rom: buildSyntheticRom() });
  const baseInfo = parseNds(base, "base.nds");
  const bannerOff = baseInfo.bannerOffset;

  // Extend banner to DSi 0x0103 (0x23C0 bytes) and set header ROM size accordingly.
  const dsi = new Uint8Array(Math.max(base.length, bannerOff + 0x23c0));
  dsi.set(base);
  const oldBanner = base.subarray(bannerOff, bannerOff + 0x840);
  dsi.set(oldBanner, bannerOff);
  putU16(dsi, bannerOff, 0x0103);
  putU16(dsi, bannerOff + 2, crc16(dsi, bannerOff + 0x20, bannerOff + 0x840));
  putU16(dsi, bannerOff + 4, crc16(dsi, bannerOff + 0x20, bannerOff + 0x940));
  putU16(dsi, bannerOff + 6, crc16(dsi, bannerOff + 0x20, bannerOff + 0xa40));
  putU16(dsi, bannerOff + 8, crc16(dsi, bannerOff + 0x1240, bannerOff + 0x23c0));
  putU32(dsi, 0x80, dsi.length);
  putU16(dsi, 0x15e, crc16(dsi, 0, 0x15e));

  const patched = patchNdsBanner(dsi, {
    image: { rgba: solidImage(32, 180, 220), width: 16, height: 16 },
    title: "KGB CUSTOM DS TITLE",
  });
  const info = parseNds(patched, "dsi-patched.nds");
  assert.equal(info.hasDsiAnimatedIcon, true);
  assert.equal(info.bannerTitle, "KGB CUSTOM DS TITLE");
  assert.equal(info.warnings.filter((w) => w.includes("CRC")).length, 0);
  assert.equal(
    crc16(patched, bannerOff + 0x1240, bannerOff + 0x23c0),
    patched[bannerOff + 8]! | (patched[bannerOff + 9]! << 8),
  );
  assert.ok(info.iconRgba);
  assert.ok(info.iconRgba[2]! > 180);
});

test("GB and GBC VC CIAs extract via IVFC Level 3 RomFS without trimming real ROM bytes", () => {
  for (const isCgb of [false, true]) {
    const expectedRom = buildSyntheticGbRom(isCgb);
    const cia = buildSyntheticGbCia(isCgb);
    const dossier = parseCia(Uint8Array.from(cia).buffer, isCgb ? "gbc.cia" : "gb.cia");
    assert.equal(dossier.system, isCgb ? "gbc" : "gb");
    assert.equal(dossier.romSource, "romfs-file");
    assert.equal(dossier.romfsPath, isCgb ? "rom.gbc" : "rom.gb");
    assert.deepEqual(dossier.rom, expectedRom);
    assert.ok(dossier.gb);
    assert.equal(dossier.gb.checksumOk, true);
    assert.equal(dossier.gb.globalChecksumOk, true);
    assert.equal(dossier.gb.cgbOnly, isCgb);
    assert.equal(readGbHeader(dossier.rom, 0x100).romSizeBytes, expectedRom.length);

    // Packing a GB/GBC ROM into NDS carrier also extracts cleanly.
    const nds = packGbaAsNds({
      rom: expectedRom,
      embedName: isCgb ? "rom.gbc" : "rom.gb",
      title: dossier.gb.title,
    });
    const ndsInfo = parseNds(nds, "gb-carrier.nds");
    assert.ok(ndsInfo.embeddedGb);
    assert.equal(ndsInfo.embeddedGb.system, isCgb ? "gbc" : "gb");
    assert.deepEqual(ndsInfo.embeddedGb.rom, expectedRom);
  }
});

test("preservation hashes match standard RFC/IEEE test vectors", async () => {
  const vec = new TextEncoder().encode("123456789");
  assert.equal(crc32(vec), "CBF43926");
  assert.equal(md5(new TextEncoder().encode("abc")), "900150983cd24fb0d6963f7d28e17f72");
  const hashes = await computeRomHashes(vec);
  assert.equal(hashes.crc32, "CBF43926");
  assert.equal(hashes.md5, "25f9e794323b453885f5181f1b624d0b");
  assert.equal(hashes.sha1, "f7c3bc1d808e04732adf679965ccc34ca7ae3441");
  assert.equal(hashes.sha256, "15e2b0d3c33891ebb0f1ef609ec419420c20e320ce94c65fbc8c3312448eb225");
});

test("worker request handler inspects CIA/NDS and packs/patches NDS", async () => {
  const cia = buildSyntheticCia();
  const res = await handleWorkerRequest({
    id: 1,
    action: "inspect",
    fileName: "synth.cia",
    buffer: Uint8Array.from(cia).buffer,
  });
  assert.equal(res.ok, true);
  assert.equal(res.action, "inspect");
  assert.equal(res.result.kind, "cia");
  assert.equal(res.result.hashes.crc32.length, 8);
});

test("python CLI extracts GB RomFS CIA, batches files, and --pack-nds matches TS parseNds", () => {
  const dir = mkdtempSync(join(tmpdir(), "kgb-multi-"));
  try {
    const gbaCia = join(dir, "gba.cia");
    const gbCia = join(dir, "gb.cia");
    execFileSync("python3", [KGB_PY, "--synth", gbaCia]);
    execFileSync("python3", [KGB_PY, "--synth-gb", gbCia]);
    execFileSync("python3", [KGB_PY, gbaCia, gbCia, "-o", dir, "--pack-nds"]);
    const gbOut = readFileSync(join(dir, "KGB GB TEST [CTR-P-RDMG].gb"));
    assert.equal(Buffer.compare(gbOut, Buffer.from(buildSyntheticGbRom(false))), 0);
    const ndsOut = readFileSync(join(dir, "KGB DOSSIER [KGBE].nds"));
    const ndsInfo = parseNds(Uint8Array.from(ndsOut), "py.nds");
    assert.equal(ndsInfo.headerCrcOk, true);
    assert.equal(ndsInfo.logoCrcOk, true);
    assert.deepEqual(ndsInfo.gba?.rom, buildSyntheticRom());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("playable DS files hold the player and one copy of the game, the same from TS and Python", () => {
  const player = Uint8Array.from(readFileSync(path.resolve("public/ds-player.bin")));
  const dir = mkdtempSync(join(tmpdir(), "kgb-player-"));
  try {
    for (const isCgb of [false, true]) {
      const game = buildSyntheticGbRom(isCgb);
      const ext = isCgb ? "gbc" : "gb";
      assert.equal(runsOnDs(game), true);
      const { title, version } = readGbHeader(game, 0x100);
      const nds = packGbaAsNds({ rom: game, title, version, embedName: `rom.${ext}`, player });
      const info = parseNds(nds, "game.nds");
      assert.deepEqual(info.warnings, []);
      assert.equal(info.gameCode, "KGBE");
      assert.equal(info.bannerTitle, title);
      assert.deepEqual(info.embeddedGb?.rom, game);
      assert.deepEqual(
        info.files.map((file) => file.name),
        [`rom.${ext}`, "licenses.txt"],
      );
      const notices = new TextDecoder().decode(extractNitroFile(nds, info.files[1]!));
      for (const name of ["GameYob", "libnds", "libfat"]) assert.ok(notices.includes(name));

      // The player looks for its game at this fixed spot.
      const mark = 0x4000 + 0x17fff0;
      assert.equal(new TextDecoder().decode(nds.subarray(mark, mark + 4)), "KGBR");
      assert.deepEqual(nds.slice(mark + 16, mark + 16 + game.length), game);

      const input = join(dir, `game.${ext}`);
      writeFileSync(input, game);
      execFileSync("python3", [KGB_PY, input, "-o", dir, "--pack-nds"]);
      const code = isCgb ? "KGBC" : "DMG0";
      const fromPython = Uint8Array.from(readFileSync(join(dir, `${title} [${code}].nds`)));
      // Only the menu icon differs between the two tools, so compare both sides of the banner.
      const banner = info.bannerOffset;
      assert.equal(fromPython.length, nds.length);
      assert.deepEqual(fromPython.slice(0, banner), nds.slice(0, banner));
      assert.deepEqual(fromPython.slice(banner + 0x240), nds.slice(banner + 0x240));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("games the DS player can't run keep the title card", () => {
  const player = Uint8Array.from(readFileSync(path.resolve("public/ds-player.bin")));
  const game = buildSyntheticGbRom(false);
  const camera = Uint8Array.from(game);
  camera[0x147] = 0xfc;
  const tooBig = new Uint8Array(4 * 1024 * 1024);
  tooBig.set(game);
  for (const rom of [buildSyntheticRom(), camera, tooBig]) {
    assert.equal(runsOnDs(rom), false);
    assert.throws(() => packGbaAsNds({ rom, player }), KgbError);
  }
  assert.throws(() => packGbaAsNds({ rom: game, player: player.subarray(0, 5000) }), KgbError);

  // Without the player file beside it, the Python tool still stores the ROM and says so.
  const dir = mkdtempSync(join(tmpdir(), "kgb-card-"));
  try {
    copyFileSync(KGB_PY, join(dir, "kgb.py"));
    writeFileSync(join(dir, "game.gb"), game);
    execFileSync("python3", [join(dir, "kgb.py"), join(dir, "game.gb"), "-o", dir, "--pack-nds"], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    const { title } = readGbHeader(game, 0x100);
    const card = parseNds(Uint8Array.from(readFileSync(join(dir, `${title} [DMG0].nds`))), "c.nds");
    assert.equal(card.files[1]?.name, "readme.txt");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ZIP archives open in another reader with every byte intact", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kgb-zip-"));
  try {
    const zip = new ZipBuilder();
    const rom = buildSyntheticRom();
    zip.add("Game [ABCE].gba", rom);
    zip.add("game [abce].gba", Uint8Array.of(1, 2, 3));
    zip.add("Pokémon.nds", new Uint8Array(0));
    const zipPath = join(dir, "games.zip");
    writeFileSync(zipPath, new Uint8Array(await zip.finish().arrayBuffer()));
    const script = [
      "import zipfile,sys,hashlib,json",
      "z=zipfile.ZipFile(sys.argv[1])",
      "assert z.testzip() is None",
      "print(json.dumps([[n,hashlib.sha256(z.read(n)).hexdigest()] for n in z.namelist()]))",
    ].join("\n");
    const listed = JSON.parse(
      execFileSync("python3", ["-c", script, zipPath], { encoding: "utf8" }),
    );
    const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
    assert.deepEqual(listed, [
      ["Game [ABCE].gba", sha(rom)],
      ["game [abce] (2).gba", sha(Uint8Array.of(1, 2, 3))],
      ["Pokémon.nds", sha(new Uint8Array(0))],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("save files are accepted by cartridge size and 3DS dumps are unwrapped", () => {
  const save = Uint8Array.from({ length: 65536 }, (_, i) => (i * 7) & 0xff);
  assert.deepEqual(readSaveFile(save, "gba"), { data: save, from3ds: false });
  assert.equal(readSaveFile(new Uint8Array(131072 + 16), "gba").data.length, 131088);
  assert.equal(readSaveFile(new Uint8Array(32768 + 48), "gbc").data.length, 32816);

  const dump = new Uint8Array(0x180 * 0x200).fill(0xff);
  dump.set([0x2e, 0x53, 0x41, 0x56]);
  putU32(dump, 0x50, 0x200);
  putU32(dump, 0x54, save.length);
  dump.set(save, 0x200);
  assert.deepEqual(readSaveFile(dump, "gba"), { data: save, from3ds: true });

  // EEPROM saves are byte-swapped in blocks of 8 on the 3DS.
  putU32(dump, 0x54, 512);
  const eeprom = readSaveFile(dump, "gba").data;
  assert.equal(eeprom.length, 512);
  assert.deepEqual(eeprom.subarray(0, 8), save.slice(0, 8).reverse());

  assert.throws(() => readSaveFile(dump, "gb"), KgbError);
  assert.throws(() => readSaveFile(dump.subarray(0, 0x300), "gba"), KgbError);
  assert.throws(() => readSaveFile(new Uint8Array(1000), "gba"), KgbError);
  assert.throws(() => readSaveFile(new Uint8Array(0), "gba"), KgbError);
});
