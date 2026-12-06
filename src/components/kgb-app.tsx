import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileArchive,
  Gamepad2,
  Layers,
  ShieldCheck,
  Sparkles,
  Terminal,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { CarrierPanel } from "@/components/kgb/carrier-panel";
import { CiaView } from "@/components/kgb/cia-view";
import { CliPanel } from "@/components/kgb/cli-panel";
import { EmulatorPlayer } from "@/components/kgb/emulator-player";
import { bytesToBlob, downloadBlob, readImageFile, rgbaToPng } from "@/components/kgb/file-helpers";
import { GbaView } from "@/components/kgb/gba-view";
import { NdsView } from "@/components/kgb/nds-view";
import { TabButton } from "@/components/kgb/shared";
import {
  caaJson,
  ndsDownloadName,
  romDownloadNameForSystem,
  trimTrailingFf,
} from "@/lib/kgb/format";
import type { GbHeader } from "@/lib/kgb/gb";
import { readGbaHeader } from "@/lib/kgb/gba";
import { computeRomHashes, type RomHashes } from "@/lib/kgb/hash";
import {
  extractNitroFile,
  previewHeaderIcon,
  squareImage,
  type NdsFile,
  type NdsInfo,
  type RgbaImage,
} from "@/lib/kgb/nds";
import { renderCarrierScreens, type CarrierLabel } from "@/lib/kgb/screen";
import { buildSyntheticCia, buildSyntheticGbCia } from "@/lib/kgb/synthetic";
import { KgbError, type Dossier, type RomSystem } from "@/lib/kgb/types";
import { inspectInWorker, packNdsInWorker, patchNdsInWorker } from "@/lib/kgb/worker-client";

type Tab = "dossier" | "play" | "cli";

type Loaded =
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

type QueueItem = {
  id: string;
  fileName: string;
  system: RomSystem | "nds" | "err";
  loaded?: Loaded;
  error?: string;
  errorNotes?: string[];
};

let queueSeq = 1;

function nextId(): string {
  return `kgb-${queueSeq++}`;
}

export function KgbApp() {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyCount, setBusyCount] = useState(0);
  const [packing, setPacking] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [trim, setTrim] = useState(false);
  const [trimmedHashes, setTrimmedHashes] = useState<RomHashes | null>(null);
  const [tab, setTab] = useState<Tab>("dossier");
  const [script, setScript] = useState("");
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [headerIcon, setHeaderIcon] = useState(true);
  const [pickedIcon, setPickedIcon] = useState<{ name: string; image: RgbaImage } | null>(null);
  const [iconNote, setIconNote] = useState<string | null>(null);
  const [customTitle, setCustomTitle] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [customMaker, setCustomMaker] = useState("");
  const [bannerTitleDraft, setBannerTitleDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const activeItem = useMemo(
    () => queue.find((item) => item.id === activeId) ?? queue[0] ?? null,
    [activeId, queue],
  );
  const loaded = activeItem?.loaded ?? null;
  const error = activeItem?.error ?? null;
  const errorNotes = activeItem?.errorNotes ?? [];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200);
  }, []);

  const dossier = loaded?.kind === "cia" ? loaded.dossier : null;
  const trimmed = useMemo(
    () => (dossier && dossier.system === "gba" ? trimTrailingFf(dossier.rom) : null),
    [dossier],
  );
  const ciaRom = trim && trimmed ? trimmed.bytes : dossier?.rom;
  const trimmedCount = trimmed?.trimmed ?? 0;

  useEffect(() => {
    if (!trim || !ciaRom || !dossier || dossier.system !== "gba" || trimmedCount === 0) {
      setTrimmedHashes(null);
      return;
    }
    let cancel = false;
    void computeRomHashes(ciaRom).then((h) => {
      if (!cancel) setTrimmedHashes(h);
    });
    return () => {
      cancel = true;
    };
  }, [ciaRom, dossier, trim, trimmedCount]);

  const activeHashes = useMemo(() => {
    if (!loaded) return null;
    if (loaded.kind === "cia" && trim && trimmedHashes) return trimmedHashes;
    return loaded.hashes;
  }, [loaded, trim, trimmedHashes]);

  const playable = useMemo<{
    rom: Uint8Array;
    title: string;
    system: RomSystem;
    hint: string;
  } | null>(() => {
    if (!loaded) return null;
    if (loaded.kind === "cia") {
      const rom = ciaRom ?? loaded.dossier.rom;
      const title =
        loaded.dossier.smdh?.short ||
        loaded.dossier.gba?.title ||
        loaded.dossier.gb?.title ||
        loaded.dossier.fileName;
      return {
        rom,
        title,
        system: loaded.dossier.system,
        hint: loaded.dossier.titleId || loaded.dossier.fileName,
      };
    }
    if (loaded.kind === "gba") {
      const header = readGbaHeader(loaded.rom);
      return {
        rom: loaded.rom,
        title: header.title || loaded.fileName,
        system: "gba",
        hint: header.gameCode || loaded.fileName,
      };
    }
    if (loaded.kind === "gb") {
      return {
        rom: loaded.rom,
        title: loaded.header.title || loaded.fileName,
        system: loaded.system,
        hint: loaded.header.manufacturerCode || loaded.fileName,
      };
    }
    if (loaded.kind === "nds") {
      if (loaded.info.gba) {
        return {
          rom: loaded.info.gba.rom,
          title: loaded.info.gba.header.title || loaded.info.bannerTitle || loaded.info.title,
          system: "gba",
          hint: loaded.info.gameCode || loaded.info.fileName,
        };
      }
      if (loaded.info.embeddedGb) {
        return {
          rom: loaded.info.embeddedGb.rom,
          title:
            loaded.info.embeddedGb.header.title || loaded.info.bannerTitle || loaded.info.title,
          system: loaded.info.embeddedGb.system,
          hint: loaded.info.gameCode || loaded.info.fileName,
        };
      }
    }
    return null;
  }, [ciaRom, loaded]);

  const baseCarrier = useMemo<{ rom: Uint8Array; label: CarrierLabel } | null>(() => {
    if (!loaded || loaded.kind === "nds") return null;
    if (loaded.kind === "cia") {
      const rom = ciaRom ?? loaded.dossier.rom;
      if (loaded.dossier.gba) {
        return {
          rom,
          label: {
            title: loaded.dossier.smdh?.short || loaded.dossier.gba.title,
            gameCode: loaded.dossier.gba.gameCode,
            maker: loaded.dossier.gba.maker,
            version: loaded.dossier.gba.version,
            bytes: rom.length,
            checksumOk: loaded.dossier.gba.checksumOk,
            embedName: "rom.gba",
            iconRgba: loaded.dossier.iconRgba,
          },
        };
      }
      if (loaded.dossier.gb) {
        return {
          rom,
          label: {
            title: loaded.dossier.smdh?.short || loaded.dossier.gb.title,
            gameCode:
              loaded.dossier.gb.manufacturerCode || loaded.dossier.productCode.slice(-4) || "GBVC",
            maker: loaded.dossier.gb.newLicensee || "01",
            version: loaded.dossier.gb.version,
            bytes: rom.length,
            checksumOk: loaded.dossier.gb.checksumOk,
            embedName: `rom.${loaded.dossier.system}`,
            iconRgba: loaded.dossier.iconRgba,
          },
        };
      }
    }
    if (loaded.kind === "gba") {
      const header = readGbaHeader(loaded.rom);
      return {
        rom: loaded.rom,
        label: {
          title: header.title,
          gameCode: header.gameCode,
          maker: header.maker,
          version: header.version,
          bytes: loaded.rom.length,
          checksumOk: header.checksumOk,
          embedName: "rom.gba",
          iconRgba: null,
        },
      };
    }
    if (loaded.kind === "gb") {
      return {
        rom: loaded.rom,
        label: {
          title: loaded.header.title,
          gameCode: loaded.header.manufacturerCode || (loaded.system === "gbc" ? "GBC0" : "DMG0"),
          maker: loaded.header.newLicensee || "01",
          version: loaded.header.version,
          bytes: loaded.rom.length,
          checksumOk: loaded.header.checksumOk,
          embedName: `rom.${loaded.system}`,
          iconRgba: null,
        },
      };
    }
    return null;
  }, [ciaRom, loaded]);

  useEffect(() => {
    if (baseCarrier) {
      setCustomTitle(baseCarrier.label.title);
      setCustomCode(baseCarrier.label.gameCode);
      setCustomMaker(baseCarrier.label.maker || "01");
    }
    if (loaded?.kind === "nds") {
      setBannerTitleDraft(loaded.info.bannerTitle || loaded.info.title);
    }
  }, [baseCarrier, loaded]);

  const carryLabel = useMemo<CarrierLabel | null>(() => {
    if (!baseCarrier) return null;
    return {
      ...baseCarrier.label,
      title: customTitle.trim() || baseCarrier.label.title,
      gameCode: customCode.trim() || baseCarrier.label.gameCode,
      maker: customMaker.trim() || baseCarrier.label.maker,
    };
  }, [baseCarrier, customCode, customMaker, customTitle]);

  const screens = useMemo(
    () => (carryLabel ? renderCarrierScreens(carryLabel) : null),
    [carryLabel],
  );

  const bannerSource = useMemo(() => {
    if (!headerIcon) return null;
    return pickedIcon?.image ?? squareImage(carryLabel?.iconRgba) ?? null;
  }, [carryLabel, headerIcon, pickedIcon]);

  const carrierBadge = carryLabel?.embedName?.endsWith(".gbc")
    ? "GBC"
    : carryLabel?.embedName?.endsWith(".gb")
      ? "GB"
      : "GBA";

  const headerPreview = useMemo(
    () => (carryLabel ? previewHeaderIcon(carryLabel.gameCode, bannerSource, carrierBadge) : null),
    [bannerSource, carrierBadge, carryLabel],
  );

  useEffect(() => {
    if (tab !== "cli" || script) return;
    fetch("/kgb.py")
      .then((r) => r.text())
      .then(setScript)
      .catch(() => setScript("The script could not be loaded."));
  }, [tab, script]);

  const ingestBuffers = useCallback(async (items: { buffer: ArrayBuffer; name: string }[]) => {
    if (items.length === 0) return;
    setPickedIcon(null);
    setIconNote(null);
    setBusyCount((c) => c + 1);
    try {
      const results = await Promise.all(
        items.map(async ({ buffer, name }): Promise<QueueItem> => {
          const id = nextId();
          try {
            const result = await inspectInWorker(buffer, name);
            if (result.kind === "cia") {
              return { id, fileName: name, system: result.dossier.system, loaded: result };
            }
            if (result.kind === "gba") {
              return { id, fileName: name, system: "gba", loaded: result };
            }
            if (result.kind === "gb") {
              return { id, fileName: name, system: result.system, loaded: result };
            }
            return { id, fileName: name, system: "nds", loaded: result };
          } catch (err) {
            if (err instanceof KgbError) {
              return {
                id,
                fileName: name,
                system: "err",
                error: err.message,
                errorNotes: err.warnings,
              };
            }
            return {
              id,
              fileName: name,
              system: "err",
              error: err instanceof Error ? err.message : "Could not read that file.",
              errorNotes: [],
            };
          }
        }),
      );
      setQueue((prev) => [...prev, ...results]);
      setActiveId(results[0]?.id ?? null);
      setTab((cur) => (cur === "cli" ? "dossier" : cur));
    } finally {
      setBusyCount((c) => Math.max(0, c - 1));
    }
  }, []);

  const onFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      const payloads = await Promise.all(
        files.map(async (f) => ({ buffer: await f.arrayBuffer(), name: f.name })),
      );
      await ingestBuffers(payloads);
    },
    [ingestBuffers],
  );

  useEffect(() => {
    const onWindowDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        setDragOver(true);
      }
    };
    const onWindowDragLeave = (e: DragEvent) => {
      if (e.clientX <= 0 || e.clientY <= 0) setDragOver(false);
    };
    const onWindowDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      setDragOver(false);
      void onFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragover", onWindowDragOver);
    window.addEventListener("dragleave", onWindowDragLeave);
    window.addEventListener("drop", onWindowDrop);
    return () => {
      window.removeEventListener("dragover", onWindowDragOver);
      window.removeEventListener("dragleave", onWindowDragLeave);
      window.removeEventListener("drop", onWindowDrop);
    };
  }, [onFiles]);

  function loadGbaSample() {
    const sample = buildSyntheticCia();
    void ingestBuffers([{ buffer: sample.slice().buffer, name: "sample-gba.cia" }]);
  }

  function loadGbSample() {
    const sample = buildSyntheticGbCia(false);
    void ingestBuffers([{ buffer: sample.slice().buffer, name: "sample-gb.cia" }]);
  }

  function dossierStem(d: Dossier): string {
    const title = d.gba?.title || d.gb?.title || d.smdh?.short || "untitled";
    const code = d.gba?.gameCode || d.gb?.manufacturerCode || d.productCode || "----";
    return romDownloadNameForSystem(title, code, d.system).replace(/\.(gba|gb|gbc)$/, "");
  }

  function saveDossierRom() {
    if (!dossier || !ciaRom) return;
    downloadBlob(bytesToBlob(ciaRom), `${dossierStem(dossier)}.${dossier.system}`);
  }

  function saveJson() {
    if (!dossier || !ciaRom) return;
    const body = caaJson(dossier, trim && trimmedCount > 0, ciaRom.length);
    downloadBlob(
      new Blob([body], { type: "application/json" }),
      `${dossierStem(dossier)}.caa.json`,
    );
  }

  function saveFooter() {
    if (!dossier?.caa) return;
    downloadBlob(bytesToBlob(dossier.caa.footer), `${dossierStem(dossier)}.caa.bin`);
  }

  async function saveIcon() {
    if (!dossier?.iconRgba) return;
    downloadBlob(await rgbaToPng(dossier.iconRgba, 48), `${dossierStem(dossier)}.png`);
  }

  function saveStandaloneRom() {
    if (!loaded || (loaded.kind !== "gba" && loaded.kind !== "gb")) return;
    if (loaded.kind === "gba") {
      const h = readGbaHeader(loaded.rom);
      downloadBlob(
        bytesToBlob(loaded.rom),
        romDownloadNameForSystem(h.title || loaded.fileName, h.gameCode, "gba"),
      );
    } else {
      downloadBlob(
        bytesToBlob(loaded.rom),
        romDownloadNameForSystem(
          loaded.header.title || loaded.fileName,
          loaded.header.manufacturerCode,
          loaded.system,
        ),
      );
    }
  }

  async function saveNds() {
    if (!baseCarrier || !carryLabel) return;
    setPacking(true);
    try {
      const nds = await packNdsInWorker({
        rom: baseCarrier.rom,
        title: carryLabel.title,
        gameCode: carryLabel.gameCode,
        maker: carryLabel.maker,
        version: carryLabel.version,
        checksumOk: carryLabel.checksumOk,
        embedName: carryLabel.embedName,
        iconRgba: carryLabel.iconRgba,
        bannerImage: bannerSource,
      });
      downloadBlob(bytesToBlob(nds), ndsDownloadName(carryLabel.title, carryLabel.gameCode));
      showToast("Packed .nds title card");
    } finally {
      setPacking(false);
    }
  }

  function saveEmbeddedRom() {
    if (loaded?.kind !== "nds") return;
    if (loaded.info.gba) {
      const header = loaded.info.gba.header;
      downloadBlob(
        bytesToBlob(loaded.info.gba.rom),
        romDownloadNameForSystem(header.title, header.gameCode, "gba"),
      );
    } else if (loaded.info.embeddedGb) {
      const emb = loaded.info.embeddedGb;
      downloadBlob(
        bytesToBlob(emb.rom),
        romDownloadNameForSystem(emb.header.title, emb.header.manufacturerCode, emb.system),
      );
    }
  }

  async function saveBannerIcon() {
    if (loaded?.kind !== "nds" || !loaded.info.iconRgba) return;
    const stem = ndsDownloadName(loaded.info.title, loaded.info.gameCode).replace(/\.nds$/, "");
    downloadBlob(await rgbaToPng(loaded.info.iconRgba, 32), `${stem}.png`);
  }

  function extractSingleNitroFile(file: NdsFile) {
    if (loaded?.kind !== "nds") return;
    const data = extractNitroFile(loaded.rom, file);
    const name = file.name.split("/").pop() || "nitro-file.bin";
    downloadBlob(bytesToBlob(data), name);
    showToast(`Extracted ${name}`);
  }

  function onPickIcon(file: File) {
    readImageFile(file)
      .then((image) => {
        setPickedIcon({ name: file.name, image });
        setIconNote(null);
        setHeaderIcon(true);
      })
      .catch((err: unknown) => {
        setIconNote(err instanceof Error ? err.message : "That picture could not be read.");
      });
  }

  async function savePatchedNds() {
    if (loaded?.kind !== "nds" || !activeItem) return;
    try {
      const nextTitle =
        bannerTitleDraft.trim() && bannerTitleDraft.trim() !== loaded.info.bannerTitle
          ? bannerTitleDraft.trim()
          : null;
      const result = await patchNdsInWorker(loaded.rom, loaded.info.fileName, {
        image: pickedIcon?.image ?? null,
        title: nextTitle,
      });
      const base = loaded.info.fileName.replace(/\.(nds|srl)$/i, "") || "cartridge";
      const name = `${base}.patched.nds`;
      downloadBlob(bytesToBlob(result.rom), name);
      setQueue((prev) =>
        prev.map((item) =>
          item.id === activeItem.id
            ? {
                ...item,
                fileName: name,
                loaded: { kind: "nds", info: result.info, rom: result.rom, hashes: result.hashes },
              }
            : item,
        ),
      );
      setPickedIcon(null);
      setIconNote(null);
      showToast("Saved patched .nds");
    } catch (err) {
      setIconNote(err instanceof Error ? err.message : "The header could not take that patch.");
    }
  }

  function downloadAllRoms() {
    let count = 0;
    for (const item of queue) {
      const l = item.loaded;
      if (!l) continue;
      if (l.kind === "cia") {
        downloadBlob(bytesToBlob(l.dossier.rom), `${dossierStem(l.dossier)}.${l.dossier.system}`);
        count++;
      } else if (l.kind === "gba") {
        const h = readGbaHeader(l.rom);
        downloadBlob(
          bytesToBlob(l.rom),
          romDownloadNameForSystem(h.title || l.fileName, h.gameCode, "gba"),
        );
        count++;
      } else if (l.kind === "gb") {
        downloadBlob(
          bytesToBlob(l.rom),
          romDownloadNameForSystem(
            l.header.title || l.fileName,
            l.header.manufacturerCode,
            l.system,
          ),
        );
        count++;
      } else if (l.kind === "nds") {
        if (l.info.gba) {
          downloadBlob(
            bytesToBlob(l.info.gba.rom),
            romDownloadNameForSystem(l.info.gba.header.title, l.info.gba.header.gameCode, "gba"),
          );
          count++;
        } else if (l.info.embeddedGb) {
          const e = l.info.embeddedGb;
          downloadBlob(
            bytesToBlob(e.rom),
            romDownloadNameForSystem(e.header.title, e.header.manufacturerCode, e.system),
          );
          count++;
        }
      }
    }
    if (count > 0) showToast(`Downloaded ${count} ROM${count > 1 ? "s" : ""}`);
  }

  function removeQueueItem(id: string) {
    setQueue((prev) => {
      const next = prev.filter((i) => i.id !== id);
      if (activeId === id) setActiveId(next[0]?.id ?? null);
      if (next.length === 0) setTab("dossier");
      return next;
    });
  }

  return (
    <div className="min-h-dvh">
      {dragOver && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-sky/75 p-6 backdrop-blur-xs"
        >
          <div className="window flex max-w-md flex-col items-center gap-2 px-8 py-7 text-center">
            <Upload className="size-9 text-red" />
            <p className="text-xl font-extrabold text-ink">Drop cartridges to inspect</p>
            <p className="text-sm font-semibold text-muted">
              Supports .cia, .cxi, .gba, .gb, .gbc, and .nds batch drops.
            </p>
          </div>
        </div>
      )}

      <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 pt-6 sm:px-6">
        <div className="flex items-start gap-3">
          <svg
            viewBox="0 0 36 36"
            className="mt-0.5 size-10 shrink-0"
            role="img"
            aria-label="KGB cartridge mark"
          >
            <rect width="36" height="36" rx="9" fill="#3d62b8" />
            <rect
              x="7"
              y="5"
              width="22"
              height="26"
              rx="3.5"
              fill="#f6d34a"
              stroke="#24408a"
              strokeWidth="2.5"
            />
            <rect
              x="10.5"
              y="8.5"
              width="15"
              height="9"
              rx="1.5"
              fill="#fffdf6"
              stroke="#24408a"
              strokeWidth="1.5"
            />
            <rect x="12" y="22" width="12" height="3.5" rx="1.2" fill="#c9352b" />
          </svg>
          <div>
            <h1 className="text-4xl font-extrabold leading-none tracking-tight text-ink">KGB</h1>
            <p className="mt-1.5 max-w-2xl text-base font-semibold leading-snug text-ink">
              Extract GBA, GB, and GBC ROMs from 3DS CIAs, verify hashes, pack DS title cards, patch
              DS icons, or play in your browser.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-field px-3 py-1.5 text-xs font-extrabold text-line-deep">
          <ShieldCheck className="size-4 text-green" aria-hidden="true" />
          Runs locally · Zero uploads
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-5 sm:px-6">
        <section
          className={"window px-4 py-5 sm:px-5 " + (dragOver ? "ring-4 ring-gold" : "")}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            void onFiles(event.dataTransfer.files);
          }}
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-lg font-extrabold">Drop .cia, .gba, .gb, .gbc, or .nds files</h2>
              <p className="mt-1 text-sm font-semibold text-muted">
                All binary parsing, hashing, and mGBA WebAssembly emulation run on your device.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => inputRef.current?.click()}
              >
                <Upload className="size-4" aria-hidden="true" />
                Choose files
              </button>
              <button type="button" className="btn btn-ghost" onClick={loadGbaSample}>
                Try GBA .cia
              </button>
              <button type="button" className="btn btn-ghost" onClick={loadGbSample}>
                Try GB .cia
              </button>
            </div>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".cia,.cxi,.app,.gba,.agb,.gb,.gbc,.sgb,.nds,.srl,application/octet-stream"
              className="sr-only"
              suppressHydrationWarning
              onChange={(event) => {
                if (event.target.files) void onFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </div>
        </section>

        {queue.length > 1 && (
          <section
            className="window flex flex-wrap items-center gap-2 px-4 py-3"
            aria-label="Loaded cartridge queue"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-line-deep">
              <Layers className="size-4" aria-hidden="true" />
              Batch ({queue.length})
            </span>
            <div className="flex flex-1 flex-wrap gap-1.5">
              {queue.map((item) => {
                const isSelected = activeItem?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={
                      "inline-flex items-center gap-1 rounded-lg border-2 pl-2.5 pr-1 text-xs font-extrabold " +
                      (isSelected
                        ? "border-line bg-gold text-ink"
                        : "border-line/40 bg-line-lite text-line-deep")
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(item.id);
                        setPickedIcon(null);
                        setIconNote(null);
                      }}
                      className="min-h-8 max-w-44 truncate py-1 text-left"
                    >
                      <span className="mr-1 font-mono uppercase opacity-75">[{item.system}]</span>
                      {item.fileName}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeQueueItem(item.id)}
                      aria-label={`Remove ${item.fileName}`}
                      className="inline-flex size-7 items-center justify-center rounded hover:bg-field/70"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={downloadAllRoms}
              className="btn btn-ghost min-h-9 px-3 py-1 text-xs"
            >
              <Download className="size-3.5" aria-hidden="true" />
              Download all ROMs
            </button>
          </section>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Workbench views"
          >
            <TabButton
              active={tab === "dossier"}
              id="tab-dossier"
              controls="panel-dossier"
              onClick={() => setTab("dossier")}
            >
              Inspect
            </TabButton>
            <TabButton
              active={tab === "play"}
              disabled={!playable}
              id="tab-play"
              controls="panel-play"
              onClick={() => setTab("play")}
            >
              <Gamepad2 className="size-4" aria-hidden="true" />
              Play
            </TabButton>
            <TabButton
              active={tab === "cli"}
              id="tab-cli"
              controls="panel-cli"
              onClick={() => setTab("cli")}
            >
              <Terminal className="size-4" aria-hidden="true" />
              CLI
            </TabButton>
          </div>

          <div className="ml-auto flex items-center gap-3">
            {toast && (
              <span
                className="rounded-lg border-2 border-line bg-gold px-3 py-1 text-xs font-extrabold text-ink"
                role="status"
                aria-live="polite"
              >
                {toast}
              </span>
            )}
            {queue.length > 0 && (
              <button
                type="button"
                className="min-h-11 px-2 text-sm font-extrabold text-line-deep underline-offset-2 hover:underline"
                onClick={() => {
                  setQueue([]);
                  setActiveId(null);
                  setPickedIcon(null);
                  setIconNote(null);
                  setTab("dossier");
                }}
              >
                Clear all
              </button>
            )}
          </div>
        </div>

        {busyCount > 0 && (
          <section className="window p-5" aria-busy="true" aria-label="Parsing cartridge">
            <div className="flex flex-col gap-3">
              <div className="h-5 w-48 rounded-md bg-line-lite" />
              <div className="h-8 w-72 rounded-md bg-line-lite" />
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="h-16 rounded-lg bg-line-lite" />
                <div className="h-16 rounded-lg bg-line-lite" />
                <div className="h-16 rounded-lg bg-line-lite" />
              </div>
            </div>
          </section>
        )}

        {tab === "cli" ? (
          <div id="panel-cli" role="tabpanel" aria-labelledby="tab-cli" className="min-w-0">
            <CliPanel
              script={script}
              copied={copied}
              onCopy={() => {
                navigator.clipboard
                  ?.writeText(script)
                  .then(() => {
                    setCopied(true);
                    showToast("Copied kgb.py");
                    window.setTimeout(() => setCopied(false), 1500);
                  })
                  .catch(() => {});
              }}
            />
          </div>
        ) : tab === "play" && playable ? (
          <div id="panel-play" role="tabpanel" aria-labelledby="tab-play" className="min-w-0">
            <EmulatorPlayer
              rom={playable.rom}
              title={playable.title}
              system={playable.system}
              namespaceHint={playable.hint}
            />
          </div>
        ) : (
          <div
            id="panel-dossier"
            role="tabpanel"
            aria-labelledby="tab-dossier"
            className="flex min-w-0 flex-col gap-4"
          >
            {error && (
              <section className="window p-4" role="alert">
                <div className="flex items-start gap-3">
                  <TriangleAlert className="mt-0.5 size-5 shrink-0 text-red" aria-hidden="true" />
                  <div>
                    <h2 className="font-extrabold text-red">Couldn’t read that file</h2>
                    <p className="mt-1 text-sm font-semibold leading-relaxed">{error}</p>
                    {errorNotes.length > 0 && (
                      <ul className="mt-2 list-disc pl-4 text-sm font-semibold text-muted">
                        {errorNotes.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </section>
            )}

            {!loaded && !error && busyCount === 0 && (
              <section className="grid gap-3 md:grid-cols-3">
                <article className="window flex flex-col gap-2.5 p-4">
                  <div className="inline-flex size-10 items-center justify-center rounded-xl bg-line-lite text-line-deep">
                    <FileArchive className="size-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-extrabold text-line-deep">
                    CIA &amp; CXI extraction
                  </h3>
                  <p className="text-sm font-semibold leading-relaxed text-muted">
                    Decompresses BLZ <code className="font-mono">.code</code> for GBA VC (
                    <code className="font-mono">.CAA</code> save &amp; LUT config) and reads IVFC
                    Level 3 RomFS for GB/GBC VC injects.
                  </p>
                </article>
                <article className="window flex flex-col gap-2.5 p-4">
                  <div className="inline-flex size-10 items-center justify-center rounded-xl bg-line-lite text-line-deep">
                    <Sparkles className="size-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-extrabold text-line-deep">
                    DS Title Cards &amp; Icons
                  </h3>
                  <p className="text-sm font-semibold leading-relaxed text-muted">
                    Packs handheld ROMs into dual-screen <code className="font-mono">.nds</code>{" "}
                    carriers, explores NitroFS files, and patches 32x32 4bpp icons (including DSi{" "}
                    <code className="font-mono">0x0103</code> banners).
                  </p>
                </article>
                <article className="window flex flex-col gap-2.5 p-4">
                  <div className="inline-flex size-10 items-center justify-center rounded-xl bg-line-lite text-line-deep">
                    <Gamepad2 className="size-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-extrabold text-line-deep">
                    Verify &amp; Play locally
                  </h3>
                  <p className="text-sm font-semibold leading-relaxed text-muted">
                    Computes CRC32, MD5, SHA-1, and SHA-256 preservation digests and boots extracted
                    ROMs immediately in mGBA WASM with OPFS save states.
                  </p>
                </article>
              </section>
            )}

            {loaded?.kind === "nds" && (
              <NdsView
                info={loaded.info}
                hashes={activeHashes}
                bannerTitleDraft={bannerTitleDraft}
                setBannerTitleDraft={setBannerTitleDraft}
                onEmbeddedRom={saveEmbeddedRom}
                onPlayEmbedded={() => setTab("play")}
                onIcon={() => void saveBannerIcon()}
                onExtractFile={extractSingleNitroFile}
                pickedName={pickedIcon?.name ?? null}
                pickedPreview={
                  pickedIcon ? previewHeaderIcon(loaded.info.gameCode, pickedIcon.image) : null
                }
                iconNote={iconNote}
                onPick={onPickIcon}
                onClearPick={() => setPickedIcon(null)}
                onPatch={() => void savePatchedNds()}
                onCopied={showToast}
              />
            )}

            {loaded && loaded.kind !== "nds" && (
              <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)] lg:items-start">
                <div className="flex min-w-0 flex-col gap-4">
                  {dossier && ciaRom && (
                    <CiaView
                      dossier={dossier}
                      trim={trim}
                      setTrim={setTrim}
                      trimmedCount={trimmedCount}
                      outSize={ciaRom.length}
                      hashes={activeHashes}
                      onRom={saveDossierRom}
                      onJson={saveJson}
                      onFooter={saveFooter}
                      onIcon={() => void saveIcon()}
                      onPlay={() => setTab("play")}
                      onCopied={showToast}
                    />
                  )}

                  {loaded.kind === "gba" && (
                    <GbaView
                      fileName={loaded.fileName}
                      rom={loaded.rom}
                      system="gba"
                      hashes={activeHashes}
                      onDownload={saveStandaloneRom}
                      onPlay={() => setTab("play")}
                      onCopied={showToast}
                    />
                  )}

                  {loaded.kind === "gb" && (
                    <GbaView
                      fileName={loaded.fileName}
                      rom={loaded.rom}
                      system={loaded.system}
                      gbHeader={loaded.header}
                      hashes={activeHashes}
                      onDownload={saveStandaloneRom}
                      onPlay={() => setTab("play")}
                      onCopied={showToast}
                    />
                  )}
                </div>

                {screens && carryLabel && headerPreview && (
                  <CarrierPanel
                    label={carryLabel}
                    top={screens.top}
                    bottom={screens.bottom}
                    onPack={() => void saveNds()}
                    packing={packing}
                    headerIcon={headerIcon}
                    setHeaderIcon={setHeaderIcon}
                    usingPicture={bannerSource !== null}
                    preview={headerPreview}
                    pickedName={pickedIcon?.name ?? null}
                    iconNote={iconNote}
                    showFile
                    customTitle={customTitle}
                    setCustomTitle={setCustomTitle}
                    customCode={customCode}
                    setCustomCode={setCustomCode}
                    customMaker={customMaker}
                    setCustomMaker={setCustomMaker}
                    onPick={onPickIcon}
                    onClearPick={() => {
                      setPickedIcon(null);
                      setIconNote(null);
                    }}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
