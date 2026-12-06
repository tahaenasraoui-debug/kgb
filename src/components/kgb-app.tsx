import { useEffect, useMemo, useRef, useState } from "react";
import { Terminal, TriangleAlert } from "lucide-react";
import { CarrierPanel } from "@/components/kgb/carrier-panel";
import { CiaView } from "@/components/kgb/cia-view";
import { CliPanel } from "@/components/kgb/cli-panel";
import { bytesToBlob, downloadBlob, extensionOf, readImageFile, rgbaToPng } from "@/components/kgb/file-helpers";
import { GbaView } from "@/components/kgb/gba-view";
import { NdsView } from "@/components/kgb/nds-view";
import { TabButton } from "@/components/kgb/shared";
import { caaJson, ndsDownloadName, romDownloadName, romDownloadNameForSystem, trimTrailingFf } from "@/lib/kgb/format";
import { readGbaHeader } from "@/lib/kgb/gba";
import {
  installBannerIcon,
  isNdsRom,
  looksLikeGba,
  packGbaAsNds,
  parseNds,
  previewHeaderIcon,
  squareImage,
  type NdsInfo,
  type RgbaImage,
} from "@/lib/kgb/nds";
import { parseCia } from "@/lib/kgb/parse";
import { renderCarrierScreens, type CarrierLabel } from "@/lib/kgb/screen";
import { buildSyntheticCia } from "@/lib/kgb/synthetic";
import { KgbError, type Dossier } from "@/lib/kgb/types";

type Tab = "dossier" | "cli";
type Loaded =
  | { kind: "cia"; dossier: Dossier }
  | { kind: "gba"; fileName: string; rom: Uint8Array }
  | { kind: "nds"; info: NdsInfo; rom: Uint8Array };

export function KgbApp() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorNotes, setErrorNotes] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [trim, setTrim] = useState(false);
  const [tab, setTab] = useState<Tab>("dossier");
  const [sha, setSha] = useState("");
  const [script, setScript] = useState("");
  const [copied, setCopied] = useState(false);
  const [headerIcon, setHeaderIcon] = useState(true);
  const [pickedIcon, setPickedIcon] = useState<{ name: string; image: RgbaImage } | null>(null);
  const [iconNote, setIconNote] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const dossier = loaded?.kind === "cia" ? loaded.dossier : null;
  const trimmed = useMemo(
    () => (dossier && dossier.system === "gba" ? trimTrailingFf(dossier.rom) : null),
    [dossier],
  );
  const ciaRom = trim && trimmed ? trimmed.bytes : dossier?.rom;
  const trimmedCount = trimmed?.trimmed ?? 0;

  const carryRom = useMemo(() => {
    if (loaded?.kind === "cia") return ciaRom ?? null;
    if (loaded?.kind === "gba") return loaded.rom;
    if (loaded?.kind === "nds") return loaded.info.gba?.rom ?? null;
    return null;
  }, [loaded, ciaRom]);

  const carryLabel = useMemo<CarrierLabel | null>(() => {
    if (!carryRom) return null;
    if (loaded?.kind === "cia" && dossier) {
      if (dossier.gba) {
        return {
          title: dossier.smdh?.short || dossier.gba.title,
          gameCode: dossier.gba.gameCode,
          maker: dossier.gba.maker,
          version: dossier.gba.version,
          bytes: carryRom.length,
          checksumOk: dossier.gba.checksumOk,
          embedName: "rom.gba",
          iconRgba: dossier.iconRgba,
        };
      }
      if (dossier.gb) {
        return {
          title: dossier.smdh?.short || dossier.gb.title,
          gameCode: dossier.gb.manufacturerCode || dossier.productCode.slice(-4) || "GBVC",
          maker: dossier.gb.newLicensee || "--",
          version: dossier.gb.version,
          bytes: carryRom.length,
          checksumOk: dossier.gb.checksumOk,
          embedName: `rom.${dossier.system}`,
          iconRgba: dossier.iconRgba,
        };
      }
    }
    if (loaded?.kind === "gba") {
      const header = readGbaHeader(loaded.rom);
      return {
        title: header.title,
        gameCode: header.gameCode,
        maker: header.maker,
        version: header.version,
        bytes: carryRom.length,
        checksumOk: header.checksumOk,
        iconRgba: null,
      };
    }
    if (loaded?.kind === "nds" && loaded.info.gba) {
      const header = loaded.info.gba.header;
      return {
        title: header.title,
        gameCode: header.gameCode,
        maker: header.maker,
        version: header.version,
        bytes: carryRom.length,
        checksumOk: header.checksumOk,
        iconRgba: loaded.info.iconRgba,
      };
    }
    return null;
  }, [carryRom, dossier, loaded]);

  const screens = useMemo(() => (carryLabel ? renderCarrierScreens(carryLabel) : null), [carryLabel]);

  const bannerSource = useMemo(() => {
    if (!headerIcon) return null;
    return pickedIcon?.image ?? squareImage(carryLabel?.iconRgba) ?? null;
  }, [carryLabel, headerIcon, pickedIcon]);
  const headerPreview = useMemo(
    () => (carryLabel ? previewHeaderIcon(carryLabel.gameCode, bannerSource) : null),
    [bannerSource, carryLabel],
  );

  useEffect(() => {
    if (!carryRom) {
      setSha("");
      return;
    }
    let cancel = false;
    crypto.subtle.digest("SHA-256", new Uint8Array(carryRom)).then((buf) => {
      if (cancel) return;
      setSha(Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join(""));
    });
    return () => {
      cancel = true;
    };
  }, [carryRom]);

  useEffect(() => {
    if (tab !== "cli" || script) return;
    fetch("/kgb.py")
      .then((r) => r.text())
      .then(setScript)
      .catch(() => setScript("The script could not be loaded."));
  }, [tab, script]);

  function fail(err: unknown) {
    setLoaded(null);
    setTab("dossier");
    if (err instanceof KgbError) {
      setError(err.message);
      setErrorNotes(err.warnings);
    } else {
      setError(err instanceof Error ? err.message : "Could not read that file.");
      setErrorNotes([]);
    }
  }

  function ingest(buffer: ArrayBuffer, name: string) {
    setError(null);
    setErrorNotes([]);
    setPickedIcon(null);
    setIconNote(null);
    const bytes = new Uint8Array(buffer);
    const ext = extensionOf(name);
    try {
      if (ext === "nds" || ext === "srl" || (ext !== "cia" && ext !== "cxi" && ext !== "gba" && ext !== "agb" && isNdsRom(bytes))) {
        setLoaded({ kind: "nds", info: parseNds(buffer, name), rom: bytes });
        setTab("dossier");
        return;
      }
      if (ext === "gba" || ext === "agb" || (ext !== "cia" && ext !== "cxi" && looksLikeGba(bytes))) {
        if (bytes.length < 0xc0) throw new KgbError("That file is too small to be a GBA game.");
        setLoaded({ kind: "gba", fileName: name, rom: bytes });
        setTab("dossier");
        return;
      }
      setLoaded({ kind: "cia", dossier: parseCia(buffer, name) });
      setTab("dossier");
    } catch (err) {
      fail(err);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      ingest(buf, file.name);
    } catch (err) {
      fail(err);
    }
  }

  function loadSample() {
    const sample = buildSyntheticCia();
    ingest(sample.slice().buffer, "sample-kgb.cia");
  }

  function dossierStem(d: Dossier): string {
    const title = d.gba?.title || d.gb?.title || d.smdh?.short || "untitled";
    const code = d.gba?.gameCode || d.gb?.manufacturerCode || d.productCode || "----";
    return romDownloadNameForSystem(title, code, d.system).replace(/\.(gba|gb|gbc)$/, "");
  }

  function saveRom() {
    if (!dossier || !ciaRom) return;
    downloadBlob(bytesToBlob(ciaRom), `${dossierStem(dossier)}.${dossier.system}`);
  }

  function saveJson() {
    if (!dossier || !ciaRom) return;
    const body = caaJson(dossier, trim && trimmedCount > 0, ciaRom.length);
    downloadBlob(new Blob([body], { type: "application/json" }), `${dossierStem(dossier)}.caa.json`);
  }

  function saveFooter() {
    if (!dossier?.caa) return;
    downloadBlob(bytesToBlob(dossier.caa.footer), `${dossierStem(dossier)}.caa.bin`);
  }

  async function saveIcon() {
    if (!dossier?.iconRgba) return;
    downloadBlob(await rgbaToPng(dossier.iconRgba, 48), `${dossierStem(dossier)}.png`);
  }

  function saveNds() {
    if (!carryRom || !carryLabel) return;
    const nds = packGbaAsNds({
      rom: carryRom,
      title: carryLabel.title,
      gameCode: carryLabel.gameCode,
      maker: carryLabel.maker,
      version: carryLabel.version,
      checksumOk: carryLabel.checksumOk,
      iconRgba: carryLabel.iconRgba,
      bannerImage: bannerSource,
    });
    downloadBlob(bytesToBlob(nds), ndsDownloadName(carryLabel.title, carryLabel.gameCode));
  }

  function saveEmbeddedGba() {
    if (loaded?.kind !== "nds" || !loaded.info.gba) return;
    const header = loaded.info.gba.header;
    downloadBlob(bytesToBlob(loaded.info.gba.rom), romDownloadName(header.title, header.gameCode));
  }

  async function saveBannerIcon() {
    if (loaded?.kind !== "nds" || !loaded.info.iconRgba) return;
    const stem = ndsDownloadName(loaded.info.title, loaded.info.gameCode).replace(/\.nds$/, "");
    downloadBlob(await rgbaToPng(loaded.info.iconRgba, 32), `${stem}.png`);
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

  function savePatchedNds() {
    if (loaded?.kind !== "nds" || !pickedIcon) return;
    try {
      const patched = installBannerIcon(loaded.rom, pickedIcon.image);
      const base = loaded.info.fileName.replace(/\.(nds|srl)$/i, "") || "cartridge";
      const name = `${base}.icon.nds`;
      downloadBlob(bytesToBlob(patched), name);
      setLoaded({ kind: "nds", info: parseNds(patched, name), rom: patched });
      setPickedIcon(null);
      setIconNote(null);
    } catch (err) {
      setIconNote(err instanceof Error ? err.message : "The header could not take that icon.");
    }
  }

  return (
    <div className="min-h-dvh">
      <header className="mx-auto max-w-3xl px-4 pt-6 sm:px-6">
        <h1 className="text-4xl font-extrabold leading-none text-ink">KGB</h1>
        <p className="mt-2 max-w-lg text-base font-semibold leading-snug text-ink">
          Get the GBA game out of a 3DS file. Pack it into a DS file. Change the DS menu icon.
        </p>
      </header>

      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5 sm:px-6">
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
            void onFile(event.dataTransfer.files[0]);
          }}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-extrabold">Drop a .cia, .gba, or .nds</h2>
              <p className="mt-1 text-sm font-semibold text-muted">Stays in this browser. Nothing is uploaded.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
                Choose file
              </button>
              <button type="button" className="btn btn-ghost" onClick={loadSample}>
                Try sample .cia
              </button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".cia,.cxi,.app,.gba,.agb,.nds,.srl,application/octet-stream"
              className="sr-only"
              suppressHydrationWarning
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void onFile(file);
              }}
            />
          </div>
        </section>

        <div className="flex items-center gap-2">
          <TabButton active={tab === "dossier"} onClick={() => setTab("dossier")}>
            File
          </TabButton>
          <TabButton active={tab === "cli"} onClick={() => setTab("cli")}>
            <Terminal className="size-4" />
            Script
          </TabButton>
          {loaded && (
            <button
              type="button"
              className="ml-auto min-h-11 px-2 text-sm font-extrabold text-line-deep underline-offset-2 hover:underline"
              onClick={() => {
                setLoaded(null);
                setError(null);
                setTab("dossier");
              }}
            >
              Close
            </button>
          )}
        </div>

        {tab === "cli" ? (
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
        ) : (
          <>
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

            {!loaded && !error && (
              <section className="grid gap-3 sm:grid-cols-3">
                {[
                  ["CIA to GBA", "Open a 3DS Virtual Console .cia and download the GBA ROM."],
                  ["GBA to DS", "Pack a .gba into a .nds. The DS shows a title card and keeps the ROM inside."],
                  ["DS file", "Download a stored GBA ROM, or replace the menu icon."],
                ].map(([title, body]) => (
                  <article key={title} className="window p-4">
                    <h3 className="font-extrabold text-line">{title}</h3>
                    <p className="mt-2 text-sm font-semibold leading-relaxed text-muted">{body}</p>
                  </article>
                ))}
              </section>
            )}

            {dossier && ciaRom && (
              <CiaView
                dossier={dossier}
                trim={trim}
                setTrim={setTrim}
                trimmedCount={trimmedCount}
                outSize={ciaRom.length}
                sha={sha}
                onRom={saveRom}
                onJson={saveJson}
                onFooter={saveFooter}
                onIcon={saveIcon}
              />
            )}

            {loaded?.kind === "gba" && <GbaView fileName={loaded.fileName} rom={loaded.rom} sha={sha} />}

            {loaded?.kind === "nds" && (
              <NdsView
                info={loaded.info}
                sha={sha}
                onGba={saveEmbeddedGba}
                onIcon={saveBannerIcon}
                pickedName={pickedIcon?.name ?? null}
                pickedPreview={pickedIcon ? previewHeaderIcon(loaded.info.gameCode, pickedIcon.image) : null}
                iconNote={iconNote}
                onPick={onPickIcon}
                onClearPick={() => setPickedIcon(null)}
                onPatch={savePatchedNds}
              />
            )}

            {screens && carryLabel && headerPreview && (
              <CarrierPanel
                label={carryLabel}
                top={screens.top}
                bottom={screens.bottom}
                onPack={saveNds}
                headerIcon={headerIcon}
                setHeaderIcon={setHeaderIcon}
                usingPicture={bannerSource !== null}
                preview={headerPreview}
                pickedName={pickedIcon?.name ?? null}
                iconNote={loaded?.kind === "nds" ? null : iconNote}
                showFile={loaded?.kind !== "nds"}
                onPick={onPickIcon}
                onClearPick={() => {
                  setPickedIcon(null);
                  setIconNote(null);
                }}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
