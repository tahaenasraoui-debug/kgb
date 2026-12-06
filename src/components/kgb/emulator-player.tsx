import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Download,
  Gamepad2,
  Grid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { MgbaPlay, MgbaStateSlot } from "@wasm-gaming/mgba-wasm";
import type { RomSystem } from "@/lib/kgb/types";
import { downloadBlob } from "./file-helpers";

export type EmulatorPlayerProps = {
  rom: Uint8Array;
  title: string;
  system: RomSystem;
  namespaceHint?: string;
};

type VirtualKey = {
  label: string;
  code: string;
  key: string;
};

const SYNTHETIC_TITLES = new Set(["KGB DOSSIER", "KGB GB TEST", "KGB GBC"]);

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

export function EmulatorPlayer({ rom, title, system, namespaceHint }: EmulatorPlayerProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const playRef = useRef<MgbaPlay | null>(null);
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

  const isSyntheticFixture = useMemo(
    () => rom.length <= 0x8000 && SYNTHETIC_TITLES.has(title.trim().toUpperCase()),
    [rom.length, title],
  );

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
    let activePlay: MgbaPlay | null = null;

    setStatus("loading");
    setErrorMsg(null);
    setPaused(false);
    stage.replaceChildren();

    async function boot() {
      try {
        const mod = await import("@wasm-gaming/mgba-wasm");
        if (cancelled || !stageRef.current) return;
        const MgbaSDK = mod.default;
        const romCopy = new Uint8Array(rom);
        const play = (await new MgbaSDK()
          .config({ jsUrl: "/mgba/mgba.js", wasmUrl: "/mgba/mgba.wasm" })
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

        if (cancelled) {
          await play.destroy();
          return;
        }
        activePlay = play;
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
      const toDestroy = activePlay ?? playRef.current;
      playRef.current = null;
      if (toDestroy) {
        void toDestroy.destroy().catch(() => {});
      }
    };
    // Intentionally reboot emulator only when cartridge/system/namespace changes; live volume/blending use play.settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rom, system, namespace, syncSlots]);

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

  return (
    <div className="flex flex-col gap-4">
      {isSyntheticFixture && (
        <div className="window px-4 py-3 text-sm font-semibold text-ink">
          <p className="font-extrabold text-line-deep">Synthetic test cartridge loaded</p>
          <p className="mt-1 text-muted">
            KGB sample files verify CIA parsing and contain minimal test bytes rather than playable
            game code. Drop a real <code className="font-mono">.gba</code>,{" "}
            <code className="font-mono">.gb</code>, <code className="font-mono">.gbc</code>, or
            decrypted VC <code className="font-mono">.cia</code> to play full titles.
          </p>
        </div>
      )}

      <section ref={shellRef} className="window overflow-hidden p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-line-lite pb-3">
          <div className="flex items-center gap-2.5">
            <span
              className={
                "inline-block size-3 rounded-full border border-ink/40 " +
                (status === "ready"
                  ? paused
                    ? "bg-gold"
                    : "bg-green"
                  : status === "error"
                    ? "bg-red"
                    : "bg-line")
              }
              aria-hidden="true"
            />
            <h2 className="text-lg font-extrabold">{title || "Untitled ROM"}</h2>
            <span className="rounded-md bg-line-lite px-2 py-0.5 font-mono text-xs font-bold text-line-deep uppercase">
              {system}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {notice && (
              <span
                className="rounded-md bg-gold px-2.5 py-1 text-xs font-extrabold text-ink"
                role="status"
                aria-live="polite"
              >
                {notice}
              </span>
            )}
            <span className="flex items-center gap-1 text-xs font-bold text-muted">
              <Gamepad2 className="size-4 text-line" aria-hidden="true" />
              mGBA WASM
            </span>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border-4 border-line-deep bg-bezel p-3 sm:p-5">
          <div className="relative mx-auto flex max-w-2xl items-center justify-center overflow-hidden rounded-xl border-2 border-ink/60 bg-bezel-deep">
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
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bezel-deep/90 text-sm font-bold text-field">
                <p>Booting mGBA core...</p>
                <p className="text-xs text-sky">Running locally via WebAssembly</p>
              </div>
            )}
            {status === "error" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bezel-deep/95 px-6 text-center text-sm font-bold text-field">
                <p className="text-gold">Emulator could not start</p>
                <p className="max-w-md text-xs text-line-lite">{errorMsg}</p>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-line-lite">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={togglePause}
                disabled={status !== "ready"}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 border-line bg-field px-3 py-1.5 font-extrabold text-line-deep disabled:opacity-45"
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
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 border-line bg-field px-3 py-1.5 font-extrabold text-line-deep disabled:opacity-45"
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
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 font-extrabold disabled:opacity-45 " +
                  (lcdBlend
                    ? "border-line bg-gold text-ink"
                    : "border-line bg-field text-line-deep")
                }
              >
                LCD blend
              </button>
              <button
                type="button"
                onClick={() => setPixelGrid((v) => !v)}
                aria-pressed={pixelGrid}
                className={
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 font-extrabold " +
                  (pixelGrid
                    ? "border-line bg-gold text-ink"
                    : "border-line bg-field text-line-deep")
                }
              >
                <Grid className="size-4" aria-hidden="true" />
                Grid
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applyVolume(volume, !muted)}
                disabled={status !== "ready"}
                aria-label={muted ? "Unmute audio" : "Mute audio"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border-2 border-line bg-field px-2.5 text-line-deep disabled:opacity-45"
              >
                {muted ? (
                  <VolumeX className="size-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="size-4" aria-hidden="true" />
                )}
              </button>
              <label className="flex items-center gap-2 text-xs text-field">
                <span className="sr-only">Volume</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => applyVolume(Number(e.target.value), false)}
                  className="w-20 accent-gold"
                />
              </label>
              <button
                type="button"
                onClick={() => void takeSnapshot()}
                disabled={status !== "ready"}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 border-line bg-field px-3 py-1.5 font-extrabold text-line-deep disabled:opacity-45"
              >
                <Camera className="size-4" aria-hidden="true" />
                Snapshot
              </button>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border-2 border-line bg-field px-2.5 text-line-deep"
              >
                {fullscreen ? (
                  <Minimize2 className="size-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 items-center gap-3 rounded-xl bg-bezel-deep/75 p-3 sm:grid-cols-[1fr_auto_1fr]">
            <div className="flex flex-col items-start gap-2">
              {system === "gba" && (
                <TouchPadButton
                  keyDef={{ label: "L shoulder", code: "KeyA", key: "a" }}
                  className="min-h-11 rounded-lg border-2 border-line bg-field px-4 text-xs font-extrabold text-line-deep"
                >
                  L
                </TouchPadButton>
              )}
              <div className="grid grid-cols-3 gap-1">
                <span />
                <TouchPadButton
                  keyDef={{ label: "Up", code: "ArrowUp", key: "ArrowUp" }}
                  className="flex size-10 items-center justify-center rounded-md border-2 border-line bg-field text-xs font-extrabold text-line-deep sm:size-11"
                >
                  U
                </TouchPadButton>
                <span />
                <TouchPadButton
                  keyDef={{ label: "Left", code: "ArrowLeft", key: "ArrowLeft" }}
                  className="flex size-10 items-center justify-center rounded-md border-2 border-line bg-field text-xs font-extrabold text-line-deep sm:size-11"
                >
                  L
                </TouchPadButton>
                <span className="flex size-10 items-center justify-center rounded-md bg-bezel text-[10px] font-bold text-line-lite sm:size-11">
                  PAD
                </span>
                <TouchPadButton
                  keyDef={{ label: "Right", code: "ArrowRight", key: "ArrowRight" }}
                  className="flex size-10 items-center justify-center rounded-md border-2 border-line bg-field text-xs font-extrabold text-line-deep sm:size-11"
                >
                  R
                </TouchPadButton>
                <span />
                <TouchPadButton
                  keyDef={{ label: "Down", code: "ArrowDown", key: "ArrowDown" }}
                  className="flex size-10 items-center justify-center rounded-md border-2 border-line bg-field text-xs font-extrabold text-line-deep sm:size-11"
                >
                  D
                </TouchPadButton>
                <span />
              </div>
            </div>

            <div className="order-last col-span-2 flex items-center justify-center gap-3 sm:order-none sm:col-span-1">
              <TouchPadButton
                keyDef={{ label: "Select", code: "ShiftRight", key: "Shift" }}
                className="min-h-11 rounded-full border-2 border-line bg-field px-4 text-xs font-extrabold text-line-deep"
              >
                Select
              </TouchPadButton>
              <TouchPadButton
                keyDef={{ label: "Start", code: "Enter", key: "Enter" }}
                className="min-h-11 rounded-full border-2 border-line bg-field px-4 text-xs font-extrabold text-line-deep"
              >
                Start
              </TouchPadButton>
            </div>

            <div className="flex flex-col items-end gap-2">
              {system === "gba" && (
                <TouchPadButton
                  keyDef={{ label: "R shoulder", code: "KeyS", key: "s" }}
                  className="min-h-11 rounded-lg border-2 border-line bg-field px-4 text-xs font-extrabold text-line-deep"
                >
                  R
                </TouchPadButton>
              )}
              <div className="flex items-center gap-2">
                <TouchPadButton
                  keyDef={{ label: "B button", code: "KeyZ", key: "z" }}
                  className="flex size-12 items-center justify-center rounded-full border-3 border-red-deep bg-red text-sm font-extrabold text-white"
                >
                  B
                </TouchPadButton>
                <TouchPadButton
                  keyDef={{ label: "A button", code: "KeyX", key: "x" }}
                  className="-mt-3 flex size-12 items-center justify-center rounded-full border-3 border-red-deep bg-red text-sm font-extrabold text-white"
                >
                  A
                </TouchPadButton>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl bg-line-lite p-3">
            <p className="text-xs font-extrabold text-line-deep">
              Save state slots (OPFS browser storage)
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {[0, 1, 2, 3].map((slotIdx) => {
                const slot = slots.find((s) => s.slot === slotIdx);
                const thumb = thumbUrls[slotIdx];
                return (
                  <div
                    key={slotIdx}
                    className="flex flex-col gap-1.5 rounded-lg border-2 border-line/40 bg-field p-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-ink">Slot {slotIdx + 1}</span>
                      <span className="text-[11px] font-semibold text-muted">
                        {slot?.savedAt
                          ? slot.savedAt.toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Empty"}
                      </span>
                    </div>
                    {thumb && (
                      <img
                        src={thumb}
                        alt={`Save slot ${slotIdx + 1}`}
                        className="pixelated h-16 w-full rounded border border-line/40 bg-bezel object-contain"
                      />
                    )}
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={status !== "ready"}
                        onClick={() => void saveSlot(slotIdx)}
                        className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded bg-line px-2 text-xs font-bold text-white disabled:opacity-45"
                      >
                        <Save className="size-3.5" aria-hidden="true" />
                        Save
                      </button>
                      <button
                        type="button"
                        disabled={status !== "ready" || !slot?.savedAt}
                        onClick={() => loadSlot(slotIdx)}
                        className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded border border-line bg-field px-2 text-xs font-bold text-line-deep disabled:opacity-45"
                      >
                        <Download className="size-3.5" aria-hidden="true" />
                        Load
                      </button>
                      {slot?.savedAt && (
                        <button
                          type="button"
                          onClick={() => void clearSlot(slotIdx)}
                          aria-label={`Clear slot ${slotIdx + 1}`}
                          className="inline-flex min-h-9 min-w-9 items-center justify-center rounded border border-line/50 bg-field text-red"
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

          <div className="rounded-xl bg-line-lite p-3 text-xs font-semibold text-ink">
            <p className="font-extrabold text-line-deep">Controls & hardware persistence</p>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
              <dt className="text-muted">D-Pad</dt>
              <dd className="font-mono font-bold text-line-deep">Arrow keys</dd>
              <dt className="text-muted">A / B</dt>
              <dd className="font-mono font-bold text-line-deep">X / Z</dd>
              <dt className="text-muted">L / R (GBA)</dt>
              <dd className="font-mono font-bold text-line-deep">A / S</dd>
              <dt className="text-muted">Start / Select</dt>
              <dd className="font-mono font-bold text-line-deep">Enter / Right Shift</dd>
              <dt className="text-muted">Controllers</dt>
              <dd className="font-bold text-line-deep">USB &amp; Bluetooth auto-detected</dd>
            </dl>
            <p className="mt-3 text-muted">
              Battery saves (SRAM / Flash) and save states stay inside your browser&apos;s OPFS
              under namespace <code className="font-mono text-line-deep">{namespace}</code>. Powered
              by mGBA (MPL-2.0).
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
