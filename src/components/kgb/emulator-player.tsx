import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Grid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { MgbaPlay, MgbaStateSlot } from "@wasm-gaming/mgba-wasm";
import { readSaveFile } from "@/lib/kgb/save";
import type { RomSystem } from "@/lib/kgb/types";
import { bytesToBlob, downloadBlob } from "./file-helpers";
import { handOverSave, nextWasmUrl, type SaveHandover } from "./mgba-saves";
import { readBatterySave, writeBatterySave } from "./save-storage";
import { Facts, type Fact } from "./shared";

/** Settles when the last game has shut down and its save is on disk. */
let stopping: Promise<void> = Promise.resolve();

export type EmulatorPlayerProps = {
  rom: Uint8Array;
  title: string;
  system: RomSystem;
  /** Download name for the save, without an extension. */
  saveName: string;
  namespaceHint?: string;
};

type VirtualKey = {
  label: string;
  code: string;
  key: string;
};

function sanitizeNamespace(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.slice(0, 48) || "kgb-rom";
}

function fireSyntheticKey(keyDef: VirtualKey, type: "keydown" | "keyup") {
  window.dispatchEvent(
    new KeyboardEvent(type, {
      key: keyDef.key,
      code: keyDef.code,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function TouchPadButton({
  keyDef,
  className,
  children,
}: {
  keyDef: VirtualKey;
  className: string;
  children: React.ReactNode;
}) {
  const activeRef = useRef(false);

  const press = () => {
    if (activeRef.current) return;
    activeRef.current = true;
    fireSyntheticKey(keyDef, "keydown");
  };

  const release = () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    fireSyntheticKey(keyDef, "keyup");
  };

  useEffect(() => {
    return () => {
      if (activeRef.current) {
        activeRef.current = false;
        fireSyntheticKey(keyDef, "keyup");
      }
    };
  }, [keyDef]);

  return (
    <button
      type="button"
      className={className}
      aria-label={keyDef.label}
      onPointerDown={(e) => {
        e.preventDefault();
        press();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
    >
      {children}
    </button>
  );
}

export function EmulatorPlayer({
  rom,
  title,
  system,
  saveName,
  namespaceHint,
}: EmulatorPlayerProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const playRef = useRef<MgbaPlay | null>(null);
  const stopPlayRef = useRef<(() => Promise<void>) | null>(null);
  const thumbUrlsRef = useRef<string[]>([]);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [lcdBlend, setLcdBlend] = useState(false);
  const [pixelGrid, setPixelGrid] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [slots, setSlots] = useState<MgbaStateSlot[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [boots, setBoots] = useState(0);
  const [incoming, setIncoming] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveInputRef = useRef<HTMLInputElement>(null);

  const namespace = useMemo(
    () => sanitizeNamespace(`${system}-${namespaceHint || title}`),
    [namespaceHint, system, title],
  );

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  const syncSlots = useCallback((play: MgbaPlay) => {
    const next = play.states.list();
    for (const url of thumbUrlsRef.current) URL.revokeObjectURL(url);
    thumbUrlsRef.current = [];
    const nextUrls: Record<number, string> = {};
    for (const s of next) {
      if (s.thumbnail) {
        const url = URL.createObjectURL(s.thumbnail);
        thumbUrlsRef.current.push(url);
        nextUrls[s.slot] = url;
      }
    }
    setThumbUrls(nextUrls);
    setSlots(next);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    let cancelled = false;

    setStatus("loading");
    setErrorMsg(null);
    setPaused(false);
    stage.replaceChildren();

    async function boot() {
      try {
        const mod = await import("@wasm-gaming/mgba-wasm");
        if (cancelled || !stageRef.current) return;
        const MgbaSDK = mod.default;
        // The previous game finishes writing its save before this one reads it.
        await stopping;
        const stored = await readBatterySave(mod.storagePath("mgba", namespace).path);
        if (cancelled || !stageRef.current) return;
        const wasmUrl = nextWasmUrl();
        const romCopy = new Uint8Array(rom);
        const play = (await new MgbaSDK()
          .config({ jsUrl: "/mgba/mgba.js", wasmUrl })
          .options({
            system: system === "gba" ? "gba" : "gb",
            gbModel: system === "gbc" ? "cgb" : "auto",
            renderFilter: "pixelated",
            aspect: "native",
            interframeBlending: lcdBlend,
            volume: muted ? 0 : volume,
            gamepads: true,
          })
          .assets({ rom: romCopy })
          .storage({ namespace })
          .mount(stageRef.current)
          .start()) as MgbaPlay;

        const handover: SaveHandover = handOverSave(wasmUrl, stored, () => {
          setSaveError(
            "This save is bigger than the game can use, so the game started without it.",
          );
        });
        const stop = async () => {
          const unread = handover.stop();
          await play.destroy();
          if (unread && stored) await writeBatterySave(play.storagePath, stored);
        };
        if (cancelled) {
          stopping = stop().catch(() => {});
          return;
        }
        stopPlayRef.current = stop;
        playRef.current = play;
        syncSlots(play);
        setStatus("ready");
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          setErrorMsg(err instanceof Error ? err.message : "Could not start the mGBA WASM core.");
        }
      }
    }

    void boot();

    return () => {
      cancelled = true;
      for (const url of thumbUrlsRef.current) URL.revokeObjectURL(url);
      thumbUrlsRef.current = [];
      const stop = stopPlayRef.current;
      playRef.current = null;
      stopPlayRef.current = null;
      if (stop) stopping = stop().catch(() => {});
    };
    // Intentionally reboot emulator only when cartridge/system/namespace changes; live volume/blending use play.settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rom, system, namespace, syncSlots, boots]);

  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(document.fullscreenElement === shellRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  function togglePause() {
    const play = playRef.current;
    if (!play) return;
    if (paused) {
      play.resume("ui");
      setPaused(false);
      showNotice("Resumed");
    } else {
      play.pause("ui");
      setPaused(true);
      showNotice("Paused");
    }
  }

  async function handleRestart() {
    const play = playRef.current;
    if (!play) return;
    await play.restart();
    setPaused(false);
    showNotice("Power cycled");
  }

  function applyVolume(nextVol: number, nextMuted: boolean) {
    setVolume(nextVol);
    setMuted(nextMuted);
    const play = playRef.current;
    if (!play) return;
    play.settings.write("volume", nextMuted ? 0 : nextVol);
  }

  function toggleLcdBlend() {
    const next = !lcdBlend;
    setLcdBlend(next);
    const play = playRef.current;
    if (!play) return;
    play.settings.write("interframeBlending", next);
    showNotice(next ? "LCD blending on" : "LCD blending off");
  }

  async function takeSnapshot() {
    const play = playRef.current;
    if (!play) return;
    const blob = await play.snapshot();
    if (!blob) {
      showNotice("No frame available");
      return;
    }
    const clean = (title || "capture").replace(/[^A-Za-z0-9._-]+/g, "-");
    downloadBlob(blob, `${clean}.png`);
    showNotice("Saved PNG screenshot");
  }

  async function toggleFullscreen() {
    const el = shellRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      await document.exitFullscreen();
    } else {
      await el.requestFullscreen();
    }
  }

  async function saveSlot(slot: number) {
    const play = playRef.current;
    if (!play) return;
    const thumb = await play.snapshot().catch(() => null);
    await play.states.save(slot, { thumbnail: thumb });
    syncSlots(play);
    showNotice(`Saved slot ${slot + 1}`);
  }

  function loadSlot(slot: number) {
    const play = playRef.current;
    if (!play) return;
    const ok = play.states.load(slot);
    showNotice(ok ? `Loaded slot ${slot + 1}` : `Slot ${slot + 1} empty or incompatible`);
  }

  async function clearSlot(slot: number) {
    const play = playRef.current;
    if (!play) return;
    await play.states.remove(slot);
    syncSlots(play);
    showNotice(`Cleared slot ${slot + 1}`);
  }

  async function exportSave() {
    const play = playRef.current;
    if (!play) return;
    setSaveError(null);
    await play.flushSaves();
    const data = await readBatterySave(play.storagePath);
    if (!data) {
      setSaveError("There’s no save yet. Save inside the game first, then try again.");
      return;
    }
    downloadBlob(bytesToBlob(data), `${saveName}.sav`);
    showNotice("Save downloaded");
  }

  async function pickSave(file: File) {
    const play = playRef.current;
    if (!play) return;
    setSaveError(null);
    setIncoming(null);
    try {
      const { data } = readSaveFile(new Uint8Array(await file.arrayBuffer()), system);
      await play.flushSaves();
      if (await readBatterySave(play.storagePath)) setIncoming({ name: file.name, data });
      else await installSave(data);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "That save could not be read.");
    }
  }

  /** The emulator writes its own save when it stops, so it must be gone before the file changes. */
  async function installSave(data: Uint8Array) {
    const play = playRef.current;
    const stop = stopPlayRef.current;
    if (!play || !stop) return;
    setIncoming(null);
    setStatus("loading");
    playRef.current = null;
    stopPlayRef.current = null;
    try {
      const path = play.storagePath;
      await stop();
      await writeBatterySave(path, data);
      showNotice("Save loaded");
    } catch {
      setSaveError("The browser couldn’t store that save.");
    }
    setBoots((n) => n + 1);
  }

  return (
    <div className="flex flex-col gap-4">
      <section ref={shellRef} className="overflow-auto bg-page">
        <div className="flex min-h-8 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-3xl font-bold tracking-tight">{title || "Untitled"}</h1>
          <p role="status" className="font-medium text-soft">
            {notice ?? ""}
          </p>
        </div>

        <div className="mt-4 rounded-xl bg-graphite p-3 sm:p-6">
          <div className="relative mx-auto flex max-w-2xl items-center justify-center overflow-hidden rounded-md bg-graphite-deep">
            <div
              ref={stageRef}
              className="mgba-stage flex aspect-3/2 w-full items-center justify-center"
              style={system !== "gba" ? { aspectRatio: "10 / 9" } : undefined}
            />
            {pixelGrid && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-25"
                style={{
                  backgroundImage:
                    "linear-gradient(to right, rgba(0,0,0,0.65) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.65) 1px, transparent 1px)",
                  backgroundSize: "4px 4px",
                }}
              />
            )}
            {status === "loading" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-graphite-deep text-white">
                <p>Starting the game…</p>
              </div>
            )}
            {status === "error" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-graphite-deep px-6 text-center text-white">
                <p className="font-semibold">The game couldn’t start</p>
                <p className="max-w-md text-sm text-shell">{errorMsg}</p>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={togglePause}
                disabled={status !== "ready"}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 font-semibold text-white bg-white/12 hover:bg-white/20 disabled:opacity-45"
              >
                {paused ? (
                  <Play className="size-4" aria-hidden="true" />
                ) : (
                  <Pause className="size-4" aria-hidden="true" />
                )}
                {paused ? "Resume" : "Pause"}
              </button>
              <button
                type="button"
                onClick={() => void handleRestart()}
                disabled={status !== "ready"}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 font-semibold text-white bg-white/12 hover:bg-white/20 disabled:opacity-45"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Reset
              </button>
              <button
                type="button"
                onClick={toggleLcdBlend}
                disabled={status !== "ready"}
                aria-pressed={lcdBlend}
                className={
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 font-semibold disabled:opacity-45 " +
                  (lcdBlend ? "bg-white text-ink" : "bg-white/12 text-white hover:bg-white/20")
                }
              >
                Blend frames
              </button>
              <button
                type="button"
                onClick={() => setPixelGrid((v) => !v)}
                aria-pressed={pixelGrid}
                className={
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 font-semibold " +
                  (pixelGrid ? "bg-white text-ink" : "bg-white/12 text-white hover:bg-white/20")
                }
              >
                <Grid className="size-4" aria-hidden="true" />
                Pixel grid
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applyVolume(volume, !muted)}
                disabled={status !== "ready"}
                aria-label={muted ? "Unmute audio" : "Mute audio"}
                className="inline-flex size-11 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/20 disabled:opacity-45"
              >
                {muted ? (
                  <VolumeX className="size-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="size-4" aria-hidden="true" />
                )}
              </button>
              <label className="flex items-center gap-2 text-white">
                <span className="sr-only">Volume</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => applyVolume(Number(e.target.value), false)}
                  className="w-20 accent-white"
                />
              </label>
              <button
                type="button"
                onClick={() => void takeSnapshot()}
                disabled={status !== "ready"}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 font-semibold text-white bg-white/12 hover:bg-white/20 disabled:opacity-45"
              >
                <Camera className="size-4" aria-hidden="true" />
                Screenshot
              </button>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                className="inline-flex size-11 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/20 disabled:opacity-45"
              >
                {fullscreen ? (
                  <Minimize2 className="size-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="mt-4 hidden grid-cols-2 items-end gap-3 pt-2 any-pointer-coarse:grid sm:grid-cols-[1fr_auto_1fr]">
            <div className="flex flex-col items-start gap-2">
              {system === "gba" && (
                <TouchPadButton
                  keyDef={{ label: "L shoulder", code: "KeyA", key: "a" }}
                  className="min-h-11 rounded-lg px-5 font-semibold bg-white/12 text-white active:bg-white/30 touch-none select-none"
                >
                  L
                </TouchPadButton>
              )}
              <div className="grid grid-cols-3 gap-1">
                <span />
                <TouchPadButton
                  keyDef={{ label: "Up", code: "ArrowUp", key: "ArrowUp" }}
                  className="flex size-12 items-center justify-center rounded-md bg-white/12 text-white active:bg-white/30 touch-none select-none"
                >
                  <ChevronUp className="size-5" aria-hidden="true" />
                </TouchPadButton>
                <span />
                <TouchPadButton
                  keyDef={{ label: "Left", code: "ArrowLeft", key: "ArrowLeft" }}
                  className="flex size-12 items-center justify-center rounded-md bg-white/12 text-white active:bg-white/30 touch-none select-none"
                >
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </TouchPadButton>
                <span className="rounded-md bg-white/12" />
                <TouchPadButton
                  keyDef={{ label: "Right", code: "ArrowRight", key: "ArrowRight" }}
                  className="flex size-12 items-center justify-center rounded-md bg-white/12 text-white active:bg-white/30 touch-none select-none"
                >
                  <ChevronRight className="size-5" aria-hidden="true" />
                </TouchPadButton>
                <span />
                <TouchPadButton
                  keyDef={{ label: "Down", code: "ArrowDown", key: "ArrowDown" }}
                  className="flex size-12 items-center justify-center rounded-md bg-white/12 text-white active:bg-white/30 touch-none select-none"
                >
                  <ChevronDown className="size-5" aria-hidden="true" />
                </TouchPadButton>
                <span />
              </div>
            </div>

            <div className="order-last col-span-2 flex items-center justify-center gap-3 sm:order-none sm:col-span-1">
              <TouchPadButton
                keyDef={{ label: "Select", code: "ShiftRight", key: "Shift" }}
                className="min-h-11 rounded-full px-5 text-sm font-semibold bg-white/12 text-white active:bg-white/30 touch-none select-none"
              >
                Select
              </TouchPadButton>
              <TouchPadButton
                keyDef={{ label: "Start", code: "Enter", key: "Enter" }}
                className="min-h-11 rounded-full px-5 text-sm font-semibold bg-white/12 text-white active:bg-white/30 touch-none select-none"
              >
                Start
              </TouchPadButton>
            </div>

            <div className="flex flex-col items-end gap-2">
              {system === "gba" && (
                <TouchPadButton
                  keyDef={{ label: "R shoulder", code: "KeyS", key: "s" }}
                  className="min-h-11 rounded-lg px-5 font-semibold bg-white/12 text-white active:bg-white/30 touch-none select-none"
                >
                  R
                </TouchPadButton>
              )}
              <div className="flex items-center gap-2">
                <TouchPadButton
                  keyDef={{ label: "B button", code: "KeyZ", key: "z" }}
                  className="flex size-14 items-center justify-center rounded-full bg-red text-lg font-semibold text-white active:bg-red-deep touch-none select-none"
                >
                  B
                </TouchPadButton>
                <TouchPadButton
                  keyDef={{ label: "A button", code: "KeyX", key: "x" }}
                  className="-mt-3 flex size-14 items-center justify-center rounded-full bg-red text-lg font-semibold text-white active:bg-red-deep touch-none select-none"
                >
                  A
                </TouchPadButton>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 grid gap-x-14 gap-y-10 md:grid-cols-2">
          <div>
            <h2 className="text-xl font-bold">Game save</h2>
            <p className="mt-1.5 max-w-[60ch] text-soft">
              Take your progress to another emulator, or bring in a .sav
              {system === "gba" ? " or a save dumped from a 3DS" : ""}.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                className="btn btn-plain"
                disabled={status !== "ready"}
                onClick={() => void exportSave()}
              >
                Export save
              </button>
              <button
                type="button"
                className="btn btn-plain"
                disabled={status !== "ready"}
                onClick={() => saveInputRef.current?.click()}
              >
                Import save
              </button>
              <input
                ref={saveInputRef}
                type="file"
                accept=".sav,.srm,.sa1,.bin,application/octet-stream"
                aria-label="Import a save file"
                tabIndex={-1}
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void pickSave(file);
                }}
              />
            </div>
            {incoming && (
              <div role="alert" className="mt-4">
                <p className="max-w-[60ch] font-semibold break-words">
                  Replace the save in this browser with {incoming.name}? Your current progress will
                  be lost unless you export it first.
                </p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="btn btn-red"
                    onClick={() => void installSave(incoming.data)}
                  >
                    Replace save
                  </button>
                  <button type="button" className="btn btn-plain" onClick={() => setIncoming(null)}>
                    Keep current save
                  </button>
                </div>
              </div>
            )}
            {saveError && (
              <p role="alert" className="mt-4 max-w-[60ch] font-semibold text-red-deep">
                {saveError}
              </p>
            )}

            <h2 className="mt-10 text-xl font-bold">Save states</h2>
            <div className="mt-3 grid grid-cols-2 gap-x-5 gap-y-6">
              {[0, 1, 2, 3].map((slotIdx) => {
                const slot = slots.find((s) => s.slot === slotIdx);
                const thumb = thumbUrls[slotIdx];
                return (
                  <div key={slotIdx} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Slot {slotIdx + 1}</span>
                      <span className="text-sm text-soft">
                        {slot?.savedAt
                          ? slot.savedAt.toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Empty"}
                      </span>
                    </div>
                    <div className="aspect-3/2 overflow-hidden rounded-md bg-tint">
                      {thumb && (
                        <img
                          src={thumb}
                          alt={`Save slot ${slotIdx + 1}`}
                          className="pixelated size-full object-contain"
                        />
                      )}
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={status !== "ready"}
                        onClick={() => void saveSlot(slotIdx)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-tint px-2 text-sm font-semibold hover:bg-shell disabled:opacity-45"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        disabled={status !== "ready" || !slot?.savedAt}
                        onClick={() => loadSlot(slotIdx)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-tint px-2 text-sm font-semibold hover:bg-shell disabled:opacity-45"
                      >
                        Load
                      </button>
                      {slot?.savedAt && (
                        <button
                          type="button"
                          onClick={() => void clearSlot(slotIdx)}
                          aria-label={`Clear slot ${slotIdx + 1}`}
                          className="inline-flex size-11 items-center justify-center rounded-lg text-red-deep hover:bg-tint"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h2 className="text-xl font-bold">Controls</h2>
            <div className="mt-3">
              <Facts
                rows={[
                  ["D-pad", "Arrow keys"],
                  ["A and B", "X and Z"],
                  ...(system === "gba" ? ([["L and R", "A and S"]] as Fact[]) : []),
                  ["Start", "Enter"],
                  ["Select", "Right Shift"],
                  ["Controller", "Plug one in or pair it"],
                ]}
              />
            </div>
            <p className="mt-4 max-w-[60ch] text-sm text-soft">
              Saves stay in this browser, on this device. Clearing site data deletes them, so export
              the ones you care about. Runs on mGBA (MPL-2.0).
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
