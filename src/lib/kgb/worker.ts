import { looksLikeGb, readGbHeader, type GbHeader } from "./gb.ts";
import { readGbaHeader } from "./gba.ts";
import { computeRomHashes, type RomHashes } from "./hash.ts";
import {
  isNdsRom,
  looksLikeGba,
  packGbaAsNds,
  parseNds,
  patchNdsBanner,
  type BannerPatch,
  type CarrierInput,
  type NdsInfo,
} from "./nds.ts";
import { parseCia } from "./parse.ts";
import { KgbError, type Dossier, type GbaHeader } from "./types.ts";

export type InspectResult =
  | { kind: "cia"; dossier: Dossier; hashes: RomHashes }
  | { kind: "gba"; fileName: string; rom: Uint8Array; header: GbaHeader; hashes: RomHashes }
  | {
      kind: "gb";
      fileName: string;
      system: "gb" | "gbc";
      rom: Uint8Array;
      header: GbHeader;
      hashes: RomHashes;
    }
  | { kind: "nds"; info: NdsInfo; rom: Uint8Array; hashes: RomHashes | null };

export type WorkerRequest =
  | { id: number; action: "inspect"; fileName: string; buffer: ArrayBuffer }
  | { id: number; action: "pack-nds"; input: CarrierInput }
  | { id: number; action: "patch-nds"; rom: Uint8Array; fileName: string; patch: BannerPatch };

export type WorkerResponse =
  | { id: number; ok: true; action: "inspect"; result: InspectResult }
  | { id: number; ok: true; action: "pack-nds"; rom: Uint8Array }
  | {
      id: number;
      ok: true;
      action: "patch-nds";
      info: NdsInfo;
      rom: Uint8Array;
      hashes: RomHashes | null;
    }
  | { id: number; ok: false; error: string; warnings: string[] };

function extOf(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

export async function inspectBuffer(buffer: ArrayBuffer, fileName: string): Promise<InspectResult> {
  const bytes = new Uint8Array(buffer);
  const ext = extOf(fileName);

  if (
    ext === "nds" ||
    ext === "srl" ||
    (ext !== "cia" &&
      ext !== "cxi" &&
      ext !== "gba" &&
      ext !== "agb" &&
      ext !== "gb" &&
      ext !== "gbc" &&
      isNdsRom(bytes))
  ) {
    const info = parseNds(buffer, fileName);
    const embedded = info.gba?.rom ?? info.embeddedGb?.rom ?? null;
    const hashes = embedded ? await computeRomHashes(embedded) : null;
    return { kind: "nds", info, rom: bytes, hashes };
  }

  if (
    ext === "gb" ||
    ext === "gbc" ||
    ext === "sgb" ||
    (ext !== "cia" && ext !== "cxi" && ext !== "gba" && ext !== "agb" && looksLikeGb(bytes))
  ) {
    if (bytes.length < 0x150)
      throw new KgbError("That file is too small to be a Game Boy cartridge.");
    const header = readGbHeader(bytes, 0x100);
    const system = ext === "gbc" || header.cgbSupported ? "gbc" : "gb";
    const hashes = await computeRomHashes(bytes);
    return { kind: "gb", fileName, system, rom: bytes, header, hashes };
  }

  if (ext === "gba" || ext === "agb" || (ext !== "cia" && ext !== "cxi" && looksLikeGba(bytes))) {
    if (bytes.length < 0xc0) throw new KgbError("That file is too small to be a GBA game.");
    const header = readGbaHeader(bytes);
    const hashes = await computeRomHashes(bytes);
    return { kind: "gba", fileName, rom: bytes, header, hashes };
  }

  const dossier = parseCia(buffer, fileName);
  const hashes = await computeRomHashes(dossier.rom);
  return { kind: "cia", dossier, hashes };
}

export async function handleWorkerRequest(req: WorkerRequest): Promise<WorkerResponse> {
  try {
    if (req.action === "inspect") {
      const result = await inspectBuffer(req.buffer, req.fileName);
      return { id: req.id, ok: true, action: "inspect", result };
    }
    if (req.action === "pack-nds") {
      const rom = packGbaAsNds(req.input);
      return { id: req.id, ok: true, action: "pack-nds", rom };
    }
    const rom = patchNdsBanner(req.rom, req.patch);
    const info = parseNds(rom, req.fileName);
    const embedded = info.gba?.rom ?? info.embeddedGb?.rom ?? null;
    const hashes = embedded ? await computeRomHashes(embedded) : null;
    return { id: req.id, ok: true, action: "patch-nds", info, rom, hashes };
  } catch (err) {
    if (err instanceof KgbError) {
      return { id: req.id, ok: false, error: err.message, warnings: err.warnings };
    }
    return {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : "Could not process that file.",
      warnings: [],
    };
  }
}

if (
  typeof window === "undefined" &&
  typeof self !== "undefined" &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === "function"
) {
  self.onmessage = (event: MessageEvent<WorkerRequest>) => {
    void handleWorkerRequest(event.data).then((response) => {
      (self as unknown as { postMessage(msg: WorkerResponse): void }).postMessage(response);
    });
  };
}
