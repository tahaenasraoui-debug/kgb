import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, Plus } from "lucide-react";
import { CarrierPanel } from "@/components/kgb/carrier-panel";
import { CiaView } from "@/components/kgb/cia-view";
import { CliPanel } from "@/components/kgb/cli-panel";
import { EmulatorPlayer } from "@/components/kgb/emulator-player";
import { bytesToBlob, downloadBlob, readImageFile, rgbaToPng } from "@/components/kgb/file-helpers";
import { GameList } from "@/components/kgb/game-list";
import {
  carrierInput,
  carrierLabel,
  fileStem,
  gameTitle,
  heldRom,
  inspectSource,
  romFile,
  type FileSource,
  type Game,
} from "@/components/kgb/games";
import { GbaView } from "@/components/kgb/gba-view";
import { Logo } from "@/components/kgb/logo";
import { NdsView } from "@/components/kgb/nds-view";
import { PortalStage, type StageGame } from "@/components/kgb/stage/portal-stage";
import type { StageAct } from "@/components/kgb/stage/scene";
import { caaJson, ndsDownloadName, trimTrailingFf } from "@/lib/kgb/format";
import { computeRomHashes, type RomHashes } from "@/lib/kgb/hash";
import {
  extractNitroFile,
  PLAYER_CODE,
  previewHeaderIcon,
  runsOnDs,
  squareImage,
  type NdsFile,
  type RgbaImage,
} from "@/lib/kgb/nds";
import { readGbHeader } from "@/lib/kgb/gb";
import { renderCarrierScreens, type CarrierLabel } from "@/lib/kgb/screen";
import { packNdsInWorker, patchNdsInWorker } from "@/lib/kgb/worker-client";
import { ZipBuilder } from "@/lib/kgb/zip";

type View = "games" | "play" | "cli";
type ZipContents = "rom" | "nds" | "both";
type Progress = { done: number; total: number };

const ACCEPT = ".cia,.cxi,.app,.gba,.agb,.gb,.gbc,.sgb,.nds,.srl,application/octet-stream";
const REPO_URL = "https://github.com/tahaenasraoui-debug/kgb";

const CONVERSIONS: [string, string][] = [
  [".cia or .cxi", "The .gba, .gb or .gbc game inside, with its icon and save type"],
  [".gb or .gbc", "A .nds file that plays the game on a DS"],
  [".gba", "A .nds file that shows a title card on a DS and stores the ROM"],
  [".nds", "Any game stored inside, every other file, and a new menu icon or title"],
];

export function KgbApp() {
  const [games, setGames] = useState<Game[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [batch, setBatch] = useState<Progress | null>(null);
  const [zipping, setZipping] = useState<Progress | null>(null);
  const [zipContents, setZipContents] = useState<ZipContents>("rom");
  const [act, setAct] = useState<StageAct>("rom");
  const [view, setView] = useState<View>("games");
  const [packing, setPacking] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [trim, setTrim] = useState(false);
  const [trimmedHashes, setTrimmedHashes] = useState<RomHashes | null>(null);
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

  const active = useMemo(
    () => games.find((game) => game.id === activeId) ?? games[0] ?? null,
    [activeId, games],
  );
  const loaded = active?.loaded ?? null;
  const dossier = loaded?.kind === "cia" ? loaded.dossier : null;
  const started = games.length > 0 || batch !== null;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  const select = useCallback((id: string) => {
    setActiveId(id);
    setPickedIcon(null);
    setIconNote(null);
  }, []);

  const trimmed = useMemo(
    () => (dossier?.system === "gba" ? trimTrailingFf(dossier.rom) : null),
    [dossier],
  );
  const trimmedCount = trimmed?.trimmed ?? 0;
  const activeRom = useMemo(() => {
    if (!loaded) return null;
    return trim && trimmed ? trimmed.bytes : (heldRom(loaded)?.rom ?? null);
  }, [loaded, trim, trimmed]);

  useEffect(() => {
    setTrimmedHashes(null);
    if (!trim || !trimmed || trimmedCount === 0) return;
    let cancelled = false;
    void computeRomHashes(trimmed.bytes).then((hashes) => {
      if (!cancelled) setTrimmedHashes(hashes);
    });
    return () => {
      cancelled = true;
    };
  }, [trim, trimmed, trimmedCount]);

  const activeHashes = trim && trimmedCount > 0 ? trimmedHashes : (loaded?.hashes ?? null);

  const playable = useMemo(() => {
    const held = loaded ? heldRom(loaded) : null;
    if (!loaded || !held || !activeRom) return null;
    // These hints name the browser save folder, so changing them would orphan existing saves.
    const hint =
      loaded.kind === "cia"
        ? loaded.dossier.titleId || loaded.dossier.fileName
        : loaded.kind === "nds"
          ? loaded.info.gameCode === PLAYER_CODE
            ? `${PLAYER_CODE}-${loaded.hashes?.crc32}` // Every playable DS file has the same code
            : loaded.info.gameCode || loaded.info.fileName
          : held.code || loaded.fileName;
    return {
      rom: activeRom,
      title: held.title,
      system: held.system,
      saveName: fileStem(loaded),
      hint,
    };
  }, [activeRom, loaded]);

  const baseLabel = useMemo(
    () => (loaded && activeRom ? carrierLabel(loaded, activeRom) : null),
    [activeRom, loaded],
  );

  useEffect(() => {
    if (baseLabel) {
      setCustomTitle(baseLabel.title);
      setCustomCode(baseLabel.gameCode);
      setCustomMaker(baseLabel.maker || "01");
    }
    if (loaded?.kind === "nds") setBannerTitleDraft(loaded.info.bannerTitle || loaded.info.title);
  }, [baseLabel, loaded]);

  const label = useMemo<CarrierLabel | null>(
    () =>
      baseLabel && {
        ...baseLabel,
        title: customTitle.trim() || baseLabel.title,
        gameCode: customCode.trim() || baseLabel.gameCode,
        maker: customMaker.trim() || baseLabel.maker,
      },
    [baseLabel, customCode, customMaker, customTitle],
  );
  const screens = useMemo(() => (label ? renderCarrierScreens(label) : null), [label]);
  const bannerImage = useMemo(
    () => (headerIcon ? (pickedIcon?.image ?? squareImage(label?.iconRgba)) : null),
    [headerIcon, label, pickedIcon],
  );
  const iconPreview = useMemo(() => {
    if (!label) return null;
    const badge = (label.embedName ?? "rom.gba").split(".").pop()!.toUpperCase();
    return previewHeaderIcon(label.gameCode, bannerImage, badge);
  }, [bannerImage, label]);

  const stageGames = useMemo<StageGame[]>(
    () =>
      games.flatMap((game) => {
        const held = game.loaded && game.loaded.kind !== "nds" ? heldRom(game.loaded) : null;
        if (!held) return [];
        return [
          {
            id: game.id,
            title: held.title,
            system: held.system,
            color: game.color,
            converted: game.loaded?.kind === "cia",
          },
        ];
      }),
    [games],
  );

  useEffect(() => {
    if (view !== "cli" || script) return;
    fetch("/kgb.py")
      .then((r) => r.text())
      .then(setScript)
      .catch(() => setScript("The script could not be loaded. Download it instead."));
  }, [view, script]);

  // One file at a time: the worker is single-threaded anyway, and a large batch never has to sit
  // in memory as raw files. Each result is usable as soon as it is ready.
  const ingest = useCallback(
    async (sources: FileSource[]) => {
      if (sources.length === 0) return;
      setView("games");
      setAct("rom");
      setZipContents("rom");
      setBatch((cur) => ({ done: cur?.done ?? 0, total: (cur?.total ?? 0) + sources.length }));
      for (const [index, source] of sources.entries()) {
        const game = await inspectSource(source);
        setGames((prev) => [...prev, game]);
        if (index === 0) select(game.id);
        setBatch((cur) =>
          cur && cur.done + 1 < cur.total ? { ...cur, done: cur.done + 1 } : null,
        );
      }
    },
    [select],
  );

  const onFiles = useCallback(
    (files: FileList) =>
      ingest(Array.from(files, (f) => ({ name: f.name, read: () => f.arrayBuffer() }))),
    [ingest],
  );

  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setDragOver(true);
    };
    const onDragLeave = (e: DragEvent) => {
      // Only when the pointer leaves the window, not when it crosses between elements.
      if (!e.relatedTarget) setDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      setDragOver(false);
      void onFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [onFiles]);

  function save(name: string, data: Uint8Array | Blob) {
    downloadBlob(data instanceof Blob ? data : bytesToBlob(data), name);
    showToast(`Downloaded ${name}`);
  }

  function saveRom(game: Game | null) {
    const file = game?.loaded ? romFile(game.loaded, trim) : null;
    if (file) save(file.name, file.data);
  }

  /** The open game uses the title, codes and icon typed in the DS panel. Others use defaults. */
  async function makeNds(game: Game): Promise<{ name: string; data: Uint8Array } | null> {
    if (!game.loaded || game.loaded.kind === "nds") return null;
    const edited = game.id === active?.id && label;
    const rom = romFile(game.loaded, trim)?.data;
    const target = edited || (rom && carrierLabel(game.loaded, rom));
    if (!rom || !target) return null;
    const { name, input } = edited
      ? carrierInput(rom, target, bannerImage)
      : carrierInput(rom, target);
    return { name, data: await packNdsInWorker(input) };
  }

  async function saveNds(game: Game | null) {
    if (!game) return;
    setPacking(true);
    try {
      const file = await makeNds(game);
      if (file) save(file.name, file.data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Couldn’t make that .nds file.");
    } finally {
      setPacking(false);
    }
  }

  function saveCartridge(id: string) {
    const game = games.find((g) => g.id === id) ?? null;
    if (act === "ds") void saveNds(game);
    else saveRom(game);
    if (active?.id !== id) select(id);
  }

  async function saveZip() {
    const targets = games.filter((game) => game.loaded);
    const zip = new ZipBuilder();
    let skipped = 0;
    setZipping({ done: 0, total: targets.length });
    try {
      for (const [index, game] of targets.entries()) {
        const before = zip.count;
        if (zipContents !== "nds") {
          const file = romFile(game.loaded!, trim);
          if (file) zip.add(file.name, file.data);
        }
        if (zipContents !== "rom") {
          const file = await makeNds(game);
          if (file) zip.add(file.name, file.data);
        }
        if (zip.count === before) skipped++;
        setZipping({ done: index + 1, total: targets.length });
        // Lets the page repaint and stay clickable between games.
        await new Promise((resolve) => setTimeout(resolve));
      }
      if (zip.count === 0) {
        showToast("None of these files can go in that ZIP.");
        return;
      }
      downloadBlob(zip.finish(), "kgb-games.zip");
      const files = `${zip.count} ${zip.count === 1 ? "file" : "files"}`;
      showToast(`Downloaded ${files} in kgb-games.zip${skipped ? `, ${skipped} left out` : ""}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Couldn’t make the ZIP.");
    } finally {
      setZipping(null);
    }
  }

  async function saveIcon() {
    if (loaded?.kind === "cia" && loaded.dossier.iconRgba) {
      save(`${fileStem(loaded)}.png`, await rgbaToPng(loaded.dossier.iconRgba, 48));
    } else if (loaded?.kind === "nds" && loaded.info.iconRgba) {
      const name = ndsDownloadName(loaded.info.title, loaded.info.gameCode);
      save(name.replace(/\.nds$/, ".png"), await rgbaToPng(loaded.info.iconRgba, 32));
    }
  }

  function saveJson() {
    if (!loaded || !dossier || !activeRom) return;
    const body = caaJson(dossier, trim && trimmedCount > 0, activeRom.length);
    save(`${fileStem(loaded)}.caa.json`, new Blob([body], { type: "application/json" }));
  }

  function saveInnerFile(file: NdsFile) {
    if (loaded?.kind !== "nds") return;
    save(file.name.split("/").pop() || "file.bin", extractNitroFile(loaded.rom, file));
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

  function clearPickedIcon() {
    setPickedIcon(null);
    setIconNote(null);
  }

  async function savePatchedNds() {
    if (loaded?.kind !== "nds" || !active) return;
    try {
      const draft = bannerTitleDraft.trim();
      const result = await patchNdsInWorker(loaded.rom, loaded.info.fileName, {
        image: pickedIcon?.image ?? null,
        title: draft && draft !== loaded.info.bannerTitle ? draft : null,
      });
      const name = `${loaded.info.fileName.replace(/\.(nds|srl)$/i, "") || "cartridge"}.patched.nds`;
      save(name, result.rom);
      setGames((prev) =>
        prev.map((game) =>
          game.id === active.id
            ? {
                ...game,
                fileName: name,
                loaded: { kind: "nds", info: result.info, rom: result.rom, hashes: result.hashes },
              }
            : game,
        ),
      );
      clearPickedIcon();
    } catch (err) {
      setIconNote(err instanceof Error ? err.message : "That change could not be saved.");
    }
  }

  function remove(id: string) {
    const next = games.filter((game) => game.id !== id);
    setGames((prev) => prev.filter((game) => game.id !== id));
    if (active?.id === id && next[0]) select(next[0].id);
    if (next.length === 0) setAct("rom");
  }

  function removeAll() {
    setGames([]);
    setActiveId(null);
    clearPickedIcon();
    setAct("rom");
  }

  function showAct(next: StageAct) {
    setAct(next);
    setZipContents(next === "ds" ? "nds" : "rom");
  }

  const gbSave = activeRom && runsOnDs(activeRom) ? readGbHeader(activeRom, 0x100).ramSizeBytes : 0;
  const dsRoms = games.flatMap((g) => {
    const held = g.loaded && g.loaded.kind !== "nds" ? heldRom(g.loaded) : null;
    return held ? [runsOnDs(held.rom)] : [];
  });
  const dsNote = dsRoms.every(Boolean)
    ? "It plays the game on a DS."
    : dsRoms.some(Boolean)
      ? "GB and GBC games up to 2 MB play on a DS. The others only show a title card."
      : "A DS shows the title card but doesn’t run the game.";

  const caption = batch
    ? batch.total > 1
      ? `Converting, ${batch.done} of ${batch.total} done`
      : "Converting"
    : stageGames.length === 0
      ? active?.error
        ? "Nothing to convert in this file."
        : "Your DS file is open below."
      : act === "ds"
        ? `Pick a card to download its .nds. ${dsNote}`
        : stageGames.length === 1
          ? "Pick the cartridge to download your game."
          : "Pick any cartridge to download that game.";

  const onStage = view === "games";

  return (
    <div className="flex min-h-dvh flex-col">
      <div className={onStage ? "stage" : ""}>
        <header className="mx-auto flex h-18 max-w-7xl items-center gap-x-6 px-5 sm:px-8">
          <button
            type="button"
            onClick={() => setView("games")}
            aria-label="KGB, back to games"
            className="mr-auto inline-flex min-h-11 items-center rounded"
          >
            <Logo className="h-7 w-auto" />
          </button>
          <button
            type="button"
            className="link min-h-11"
            aria-current={view === "cli" ? "page" : undefined}
            onClick={() => setView(view === "cli" ? "games" : "cli")}
          >
            {view === "cli" ? "Back to games" : "Command line"}
          </button>
          <a
            href={REPO_URL}
            className="link hidden min-h-11 items-center sm:inline-flex"
            rel="noreferrer"
            target="_blank"
          >
            Source code
          </a>
          {started && onStage && (
            <button
              type="button"
              className="btn btn-blue"
              onClick={() => inputRef.current?.click()}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>
                Add<span className="max-sm:sr-only"> files</span>
              </span>
            </button>
          )}
        </header>

        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          aria-label="Add game files"
          tabIndex={-1}
          className="sr-only"
          suppressHydrationWarning
          onChange={(event) => {
            if (event.target.files?.length) void onFiles(event.target.files);
            event.target.value = "";
          }}
        />

        {!started && onStage && (
          <section className="mx-auto grid max-w-7xl gap-x-14 gap-y-5 px-5 pt-6 sm:px-8 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] md:items-end md:pt-10">
            <h1 className="text-[clamp(2.5rem,5.6vw,4.5rem)] leading-[1.02] font-extrabold tracking-[-0.03em]">
              Get your GBA games back out of 3DS files
            </h1>
            <div>
              <p className="max-w-[46ch] text-lg leading-relaxed">
                Drop your .cia files anywhere on this page, as many as you like. Each one turns back
                into a game you can keep, play or make a DS file from.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
                <button
                  type="button"
                  className="btn btn-blue min-h-13 px-6 text-lg"
                  onClick={() => inputRef.current?.click()}
                >
                  Choose files
                </button>
                <p className="text-soft">Your files never leave this device.</p>
              </div>
            </div>
          </section>
        )}

        <PortalStage
          games={stageGames}
          act={act}
          started={started}
          excited={dragOver || batch !== null}
          hidden={!onStage}
          caption={caption}
          onDownload={saveCartridge}
        >
          {stageGames.length > 0 && (
            <button
              type="button"
              className={"btn " + (act === "rom" ? "btn-graphite" : "btn-red")}
              onClick={() => showAct(act === "rom" ? "ds" : "rom")}
            >
              {act === "ds"
                ? `Back to ${stageGames.length === 1 ? "the cartridge" : "cartridges"}`
                : `Turn into ${stageGames.length === 1 ? "a DS file" : "DS files"}`}
            </button>
          )}
          {games.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="What to put in the ZIP"
                className="field w-auto"
                value={zipContents}
                onChange={(event) => setZipContents(event.target.value as ZipContents)}
              >
                <option value="rom">All ROMs</option>
                <option value="nds">All DS files</option>
                <option value="both">ROMs and DS files</option>
              </select>
              <button
                type="button"
                className="btn btn-plain"
                disabled={zipping !== null || batch !== null}
                onClick={() => void saveZip()}
              >
                <Download className="size-4" aria-hidden="true" />
                {zipping ? `Packing ${zipping.done} of ${zipping.total}` : "Download ZIP"}
              </button>
            </div>
          )}
        </PortalStage>
      </div>

      <main className="mx-auto w-full max-w-7xl flex-1 px-5 pt-8 pb-20 sm:px-8">
        {view === "cli" && (
          <CliPanel
            script={script}
            copied={copied}
            onCopy={() => {
              navigator.clipboard
                ?.writeText(script)
                .then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                })
                .catch(() => {});
            }}
          />
        )}

        {view === "play" && playable && (
          <>
            <button
              type="button"
              className="link mb-3 inline-flex min-h-11 items-center gap-1.5"
              onClick={() => setView("games")}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to games
            </button>
            <EmulatorPlayer
              rom={playable.rom}
              title={playable.title}
              system={playable.system}
              saveName={playable.saveName}
              namespaceHint={playable.hint}
            />
          </>
        )}

        {onStage && !started && (
          <section className="max-w-4xl pt-4">
            <h2 className="text-2xl font-bold tracking-tight">What you get from each file</h2>
            <dl className="mt-4">
              {CONVERSIONS.map(([from, to]) => (
                <div
                  key={from}
                  className="grid gap-x-8 border-t border-rule py-4 sm:grid-cols-[13rem_minmax(0,1fr)]"
                >
                  <dt className="text-lg font-semibold">{from}</dt>
                  <dd className="text-lg text-soft">{to}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 max-w-[65ch] text-soft">
              3DS files need to be decrypted first, which GodMode9 does on your console. Only use
              games you own.
            </p>
          </section>
        )}

        {onStage && active && (
          <div
            className={
              games.length > 1 ? "grid gap-x-12 gap-y-10 lg:grid-cols-[17rem_minmax(0,1fr)]" : ""
            }
          >
            {games.length > 1 && (
              <div>
                <GameList games={games} activeId={active.id} onSelect={select} onRemove={remove} />
                <button type="button" className="link mt-2 min-h-11 text-sm" onClick={removeAll}>
                  Remove all
                </button>
              </div>
            )}

            {active.error && (
              <section role="alert">
                <h2 className="text-3xl font-bold tracking-tight">Couldn’t read this file</h2>
                <p className="mt-1 text-sm break-all text-soft">{active.fileName}</p>
                <p className="mt-4 max-w-[65ch]">{active.error}</p>
                {active.errorNotes?.map((note) => (
                  <p key={note} className="mt-2 max-w-[65ch] text-soft">
                    {note}
                  </p>
                ))}
                {games.length === 1 && (
                  <button type="button" className="btn btn-plain mt-6" onClick={removeAll}>
                    Start over
                  </button>
                )}
              </section>
            )}

            {loaded?.kind === "nds" && (
              <NdsView
                key={active.id}
                info={loaded.info}
                hashes={loaded.hashes}
                bannerTitleDraft={bannerTitleDraft}
                setBannerTitleDraft={setBannerTitleDraft}
                onEmbeddedRom={() => saveRom(active)}
                onPlayEmbedded={() => setView("play")}
                onIcon={() => void saveIcon()}
                onExtractFile={saveInnerFile}
                pickedName={pickedIcon?.name ?? null}
                pickedPreview={
                  pickedIcon ? previewHeaderIcon(loaded.info.gameCode, pickedIcon.image) : null
                }
                iconNote={iconNote}
                onPick={onPickIcon}
                onClearPick={clearPickedIcon}
                onPatch={() => void savePatchedNds()}
                onCopied={showToast}
              />
            )}

            {loaded && loaded.kind !== "nds" && (
              <div className="grid min-w-0 gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                {loaded.kind === "cia" ? (
                  <CiaView
                    dossier={loaded.dossier}
                    trim={trim}
                    setTrim={setTrim}
                    trimmedCount={trimmedCount}
                    outSize={activeRom?.length ?? 0}
                    hashes={activeHashes}
                    onRom={() => saveRom(active)}
                    onJson={saveJson}
                    onFooter={() => {
                      const footer = loaded.dossier.caa?.footer;
                      if (footer) save(`${fileStem(loaded)}.caa.bin`, footer);
                    }}
                    onIcon={() => void saveIcon()}
                    onPlay={() => setView("play")}
                    onCopied={showToast}
                  />
                ) : (
                  <GbaView
                    fileName={loaded.fileName}
                    rom={loaded.rom}
                    system={loaded.kind === "gba" ? "gba" : loaded.system}
                    gbHeader={loaded.kind === "gb" ? loaded.header : undefined}
                    hashes={activeHashes}
                    onDownload={() => saveRom(active)}
                    onPlay={() => setView("play")}
                    onCopied={showToast}
                  />
                )}

                {screens && label && iconPreview && (
                  <CarrierPanel
                    runsGame={runsOnDs(activeRom!)}
                    bigSave={gbSave > 8192}
                    embedName={label.embedName ?? "rom.gba"}
                    top={screens.top}
                    bottom={screens.bottom}
                    onPack={() => void saveNds(active)}
                    packing={packing}
                    headerIcon={headerIcon}
                    setHeaderIcon={setHeaderIcon}
                    preview={iconPreview}
                    pickedName={pickedIcon?.name ?? null}
                    iconNote={iconNote}
                    customTitle={customTitle}
                    setCustomTitle={setCustomTitle}
                    customCode={customCode}
                    setCustomCode={setCustomCode}
                    customMaker={customMaker}
                    setCustomMaker={setCustomMaker}
                    onPick={onPickIcon}
                    onClearPick={clearPickedIcon}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {dragOver && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-3 z-40 rounded-xl border-3 border-blue"
        />
      )}
      <p
        role="status"
        className={
          "pointer-events-none fixed bottom-6 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-ink px-4 py-3 font-medium break-words text-white transition-opacity duration-200 " +
          (toast ? "opacity-100" : "opacity-0")
        }
      >
        {toast ?? ""}
      </p>
      <p className="sr-only" role="status">
        {active && !batch && games.length > 0 ? `${gameTitle(active)} is open` : ""}
      </p>
    </div>
  );
}
