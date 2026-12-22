import type { RomHashes } from "./hash.ts";
import { runsOnDs, type BannerPatch, type CarrierInput, type NdsInfo } from "./nds.ts";
import {
  handleWorkerRequest,
  type InspectResult,
  type WorkerRequest,
  type WorkerResponse,
} from "./worker.ts";
import { KgbError } from "./types.ts";

export type { InspectResult };

type Pending = {
  resolve: (res: WorkerResponse) => void;
  reject: (err: Error) => void;
};

let workerInstance: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function resetWorker(err: Error) {
  for (const [, entry] of pending) entry.reject(err);
  pending.clear();
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
}

function getWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  if (workerInstance) return workerInstance;
  try {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const res = event.data;
      const entry = pending.get(res.id);
      if (!entry) return;
      pending.delete(res.id);
      entry.resolve(res);
    };
    w.onerror = (event) => {
      resetWorker(new KgbError(event.message || "Background worker crashed."));
    };
    workerInstance = w;
    return w;
  } catch {
    return null;
  }
}

async function dispatch(req: WorkerRequest): Promise<WorkerResponse> {
  const w = getWorker();
  if (!w) return handleWorkerRequest(req);
  return new Promise<WorkerResponse>((resolve, reject) => {
    pending.set(req.id, { resolve, reject });
    try {
      w.postMessage(req);
    } catch (err) {
      pending.delete(req.id);
      reject(err instanceof Error ? err : new Error("Failed to send data to worker."));
    }
  });
}

function unwrapError(res: Extract<WorkerResponse, { ok: false }>): KgbError {
  return new KgbError(res.error, res.warnings);
}

export async function inspectInWorker(
  buffer: ArrayBuffer,
  fileName: string,
): Promise<InspectResult> {
  const res = await dispatch({ id: nextId++, action: "inspect", fileName, buffer });
  if (!res.ok) throw unwrapError(res);
  if (res.action !== "inspect") throw new KgbError("Unexpected worker response.");
  return res.result;
}

let playerFile: Promise<Uint8Array> | null = null;

/** The emulator that goes inside playable DS files. Fetched once, when it is first needed. */
function loadPlayer(): Promise<Uint8Array> {
  playerFile ??= fetch("/ds-player.bin")
    .then(async (res) => {
      if (!res.ok) throw new Error();
      return new Uint8Array(await res.arrayBuffer());
    })
    .catch(() => {
      playerFile = null; // Lets the next click try again
      throw new KgbError("Couldn’t load the DS player. Check your connection and try again.");
    });
  return playerFile;
}

/** Makes a DS file that runs the game when it can, and a title card otherwise. */
export async function packNdsInWorker(card: CarrierInput): Promise<Uint8Array> {
  const input = runsOnDs(card.rom) ? { ...card, player: await loadPlayer() } : card;
  const res = await dispatch({ id: nextId++, action: "pack-nds", input });
  if (!res.ok) throw unwrapError(res);
  if (res.action !== "pack-nds") throw new KgbError("Unexpected worker response.");
  return res.rom;
}

export async function patchNdsInWorker(
  rom: Uint8Array,
  fileName: string,
  patch: BannerPatch,
): Promise<{ info: NdsInfo; rom: Uint8Array; hashes: RomHashes | null }> {
  const res = await dispatch({ id: nextId++, action: "patch-nds", rom, fileName, patch });
  if (!res.ok) throw unwrapError(res);
  if (res.action !== "patch-nds") throw new KgbError("Unexpected worker response.");
  return { info: res.info, rom: res.rom, hashes: res.hashes };
}
