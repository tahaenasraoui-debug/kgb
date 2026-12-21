import {
  formatBytes,
  ndsDownloadName,
  romDownloadNameForSystem,
  trimTrailingFf,
} from "@/lib/kgb/format";
import type { GbHeader } from "@/lib/kgb/gb";
import { readGbaHeader } from "@/lib/kgb/gba";
import type { RomHashes } from "@/lib/kgb/hash";
import { squareImage, type CarrierInput, type NdsInfo } from "@/lib/kgb/nds";
import type { CarrierLabel } from "@/lib/kgb/screen";
import { KgbError, type Dossier, type RomSystem } from "@/lib/kgb/types";
import { inspectInWorker } from "@/lib/kgb/worker-client";
import type { Fact } from "./shared";
import { randomCartColor } from "./stage/cart-colors";

export type Loaded =
  | { kind: "cia"; dossier: Dossier; hashes: RomHashes }
  | { kind: "gba"; fileName: string; rom: Uint8Array; hashes: RomHashes }
  | {
      kind: "gb";
      fileName: string;
      system: "gb" | "gbc";
      rom: Uint8Array;
      header: GbHeader;
      hashes: RomHashes;
    }
  | { kind: "nds"; info: NdsInfo; rom: Uint8Array; hashes: RomHashes | null };

export type Game = {
  id: string;
  fileName: string;
  /** Index into CART_COLORS. */
  color: number;
  loaded?: Loaded;
  error?: string;
  errorNotes?: string[];
};

export type FileSource = { name: string; read: () => Promise<ArrayBuffer> };

let nextId = 1;
let lastColor = -1;

export async function inspectSource({ name, read }: FileSource): Promise<Game> {
  lastColor = randomCartColor(lastColor);
  const base = { id: `kgb-${nextId++}`, fileName: name, color: lastColor };
  try {
    return { ...base, loaded: await inspectInWorker(await read(), name) };
  } catch (err) {
    return {
      ...base,
      error: err instanceof Error ? err.message : "Could not read that file.",
      errorNotes: err instanceof KgbError ? err.warnings : [],
    };
  }
}

/** The handheld ROM a file holds, whatever wrapper it arrived in. */
export type HeldRom = { rom: Uint8Array; system: RomSystem; title: string; code: string };

export function heldRom(loaded: Loaded): HeldRom | null {
  if (loaded.kind === "cia") {
    const d = loaded.dossier;
    return {
      rom: d.rom,
      system: d.system,
      title: d.smdh?.short || d.gba?.title || d.gb?.title || d.fileName,
      code: d.gba?.gameCode || d.gb?.manufacturerCode || d.productCode || "",
    };
  }
  if (loaded.kind === "gba") {
    const header = readGbaHeader(loaded.rom);
    return {
      rom: loaded.rom,
      system: "gba",
      title: header.title || loaded.fileName,
      code: header.gameCode,
    };
  }
  if (loaded.kind === "gb") {
    return {
      rom: loaded.rom,
      system: loaded.system,
      title: loaded.header.title || loaded.fileName,
      code: loaded.header.manufacturerCode,
    };
  }
  const { gba, embeddedGb } = loaded.info;
  if (gba) {
    return {
      rom: gba.rom,
      system: "gba",
      title: gba.header.title || loaded.info.bannerTitle || loaded.info.title,
      code: gba.header.gameCode,
    };
  }
  if (embeddedGb) {
    return {
      rom: embeddedGb.rom,
      system: embeddedGb.system,
      title: embeddedGb.header.title || loaded.info.bannerTitle || loaded.info.title,
      code: embeddedGb.header.manufacturerCode,
    };
  }
  return null;
}

export function gameTitle(game: Game): string {
  const l = game.loaded;
  if (!l) return game.fileName;
  if (l.kind === "nds") return l.info.bannerTitle || l.info.title || game.fileName;
  return heldRom(l)?.title ?? game.fileName;
}

/** Download name without an extension. Internal ROM titles keep names stable across sources. */
export function fileStem(loaded: Loaded): string {
  if (loaded.kind === "cia") {
    const d = loaded.dossier;
    const title = d.gba?.title || d.gb?.title || d.smdh?.short || "untitled";
    const code = d.gba?.gameCode || d.gb?.manufacturerCode || d.productCode || "----";
    return romDownloadNameForSystem(title, code, d.system).replace(/\.(gba|gb|gbc)$/, "");
  }
  const held = heldRom(loaded);
  if (!held) return "untitled";
  return romDownloadNameForSystem(held.title, held.code, held.system).replace(
    /\.(gba|gb|gbc)$/,
    "",
  );
}

export function romFile(loaded: Loaded, trim: boolean): { name: string; data: Uint8Array } | null {
  const held = heldRom(loaded);
  if (!held) return null;
  const canTrim = trim && loaded.kind === "cia" && held.system === "gba";
  return {
    name: `${fileStem(loaded)}.${held.system}`,
    data: canTrim ? trimTrailingFf(held.rom).bytes : held.rom,
  };
}

/** What gets written on the DS title card, before any edits. */
export function carrierLabel(loaded: Loaded, rom: Uint8Array): CarrierLabel | null {
  if (loaded.kind === "nds") return null;
  const held = heldRom(loaded);
  if (!held) return null;
  const gba =
    loaded.kind === "cia" ? loaded.dossier.gba : loaded.kind === "gba" ? readGbaHeader(rom) : null;
  const gb =
    loaded.kind === "cia" ? loaded.dossier.gb : loaded.kind === "gb" ? loaded.header : null;
  const fallback =
    loaded.kind === "cia"
      ? loaded.dossier.productCode.slice(-4) || "GBVC"
      : held.system === "gbc"
        ? "GBC0"
        : "DMG0";
  return {
    title: held.title,
    gameCode: gba ? gba.gameCode : gb?.manufacturerCode || fallback,
    maker: gba ? gba.maker : gb?.newLicensee || "01",
    version: gba?.version ?? gb?.version ?? 0,
    bytes: rom.length,
    checksumOk: gba?.checksumOk ?? gb?.checksumOk ?? false,
    embedName: `rom.${held.system}`,
    iconRgba: loaded.kind === "cia" ? loaded.dossier.iconRgba : null,
  };
}

export function carrierInput(
  rom: Uint8Array,
  label: CarrierLabel,
  bannerImage: CarrierInput["bannerImage"] = squareImage(label.iconRgba),
): { name: string; input: CarrierInput } {
  return {
    name: ndsDownloadName(label.title, label.gameCode),
    input: {
      rom,
      title: label.title,
      gameCode: label.gameCode,
      maker: label.maker,
      version: label.version,
      checksumOk: label.checksumOk,
      embedName: label.embedName,
      iconRgba: label.iconRgba,
      bannerImage,
    },
  };
}

export const SYSTEM_NAMES = { gba: "GBA", gb: "GB", gbc: "GBC" } as const;

export function gbFacts(header: GbHeader): Fact[] {
  return [
    ["Cartridge", header.cartridgeTypeName],
    ["Save memory", header.ramSizeBytes > 0 ? formatBytes(header.ramSizeBytes) : "None"],
    [
      "Color support",
      header.cgbOnly ? "Color only" : header.cgbSupported ? "Color and original" : "Original only",
    ],
  ];
}
