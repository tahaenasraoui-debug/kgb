/**
 * mgba-wasm loads the stored save before the game runs, but for many GBA games mGBA only learns
 * the save chip when the game first touches it. The early load is dropped, the game sees a blank
 * save, and the blank one is then written over the player's file. This hands the save over again
 * once the chip is known, then restarts the game so it reads it.
 */

type MgbaModule = {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _mgbawasm_sram_save(): number;
  _mgbawasm_sram_ptr(): number;
  _mgbawasm_sram_load(ptr: number, size: number): number;
  _mgbawasm_reset(): void;
};
type ModuleArgs = { locateFile(path: string): string };
type CreateModule = (args: ModuleArgs) => Promise<MgbaModule>;

const modules = new Map<string, MgbaModule>();
let hooked = false;
let bootCount = 0;

/** The library keeps its module private, so note each one as the loader script creates it. */
function hookModules() {
  if (hooked) return;
  hooked = true;
  let create: CreateModule | undefined;
  Object.defineProperty(window, "createMgbaModule", {
    configurable: true,
    get: () =>
      create &&
      (async (args: ModuleArgs) => {
        const mod = await create!(args);
        modules.set(args.locateFile("mgba.wasm"), mod);
        return mod;
      }),
    set: (value: CreateModule) => {
      create = value;
    },
  });
}

/** A WASM address unique to one boot, which is how its module is found again. */
export function nextWasmUrl(): string {
  hookModules();
  return `/mgba/mgba.wasm#${++bootCount}`;
}

const POLL_MS = 50;
/** Clock bytes that a stored save may carry past the chip's own size. */
const CLOCK_BYTES = 48;

export type SaveHandover = {
  /** Stops watching. True when the game never received the save, so the file must be put back. */
  stop(): boolean;
};

export function handOverSave(
  wasmUrl: string,
  stored: Uint8Array | null,
  /** The game uses a smaller chip than this save was made for. */
  onMismatch: () => void,
): SaveHandover {
  const mod = modules.get(wasmUrl);
  modules.delete(wasmUrl);
  if (!mod || !stored) return { stop: () => false };

  let pending = true;
  let sizeSeenAt = 0;
  const timer = window.setInterval(() => {
    const size = mod._mgbawasm_sram_save();
    if (!size) return;
    // Flash and EEPROM chips are first taken for their small version, then grow.
    if (size + CLOCK_BYTES < stored.length) {
      sizeSeenAt ||= Date.now();
      if (Date.now() - sizeSeenAt > 5000) {
        window.clearInterval(timer);
        onMismatch();
      }
      return;
    }
    window.clearInterval(timer);
    pending = false;
    const at = mod._mgbawasm_sram_ptr();
    const current = mod.HEAPU8.subarray(at, at + Math.min(size, stored.length));
    if (current.every((byte, i) => byte === stored[i])) return;
    const ptr = mod._malloc(stored.length);
    mod.HEAPU8.set(stored, ptr);
    mod._mgbawasm_sram_load(ptr, stored.length);
    mod._free(ptr);
    mod._mgbawasm_reset();
  }, POLL_MS);

  return {
    stop() {
      window.clearInterval(timer);
      return pending;
    },
  };
}
