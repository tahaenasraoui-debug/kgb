import { useMemo, useState } from "react";
import { Download, Play, Search } from "lucide-react";
import { formatBytes } from "@/lib/kgb/format";
import type { RomHashes } from "@/lib/kgb/hash";
import type { NdsFile, NdsInfo } from "@/lib/kgb/nds";
import { Action, HashPanel, HeaderIconFields, IconPlate } from "./shared";

export function NdsView({
  info,
  hashes,
  bannerTitleDraft,
  setBannerTitleDraft,
  onEmbeddedRom,
  onPlayEmbedded,
  onIcon,
  onExtractFile,
  pickedName,
  pickedPreview,
  iconNote,
  onPick,
  onClearPick,
  onPatch,
  onCopied,
}: {
  info: NdsInfo;
  hashes: RomHashes | null;
  bannerTitleDraft: string;
  setBannerTitleDraft: (value: string) => void;
  onEmbeddedRom: () => void;
  onPlayEmbedded: () => void;
  onIcon: () => void;
  onExtractFile: (file: NdsFile) => void;
  pickedName: string | null;
  pickedPreview: Uint8ClampedArray | null;
  iconNote: string | null;
  onPick: (file: File) => void;
  onClearPick: () => void;
  onPatch: () => void;
  onCopied?: (msg: string) => void;
}) {
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [filter, setFilter] = useState("");
  const [tone, setTone] = useState<"light" | "dark">("light");

  const filteredFiles = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return info.files;
    return info.files.filter((f) => f.name.toLowerCase().includes(q));
  }, [filter, info.files]);

  const shownFiles = showAllFiles ? filteredFiles : filteredFiles.slice(0, 8);
  const embedded = info.gba ?? info.embeddedGb;
  const embeddedExt = info.gba ? "gba" : (info.embeddedGb?.system ?? "gba");
  const bannerVersionLabel = info.hasDsiAnimatedIcon
    ? "DSi animated banner (0x0103)"
    : info.bannerVersion > 0
      ? `DS banner v${info.bannerVersion & 0xff}`
      : "No banner";

  const canPatch =
    Boolean(pickedName) ||
    (bannerTitleDraft.trim().length > 0 && bannerTitleDraft.trim() !== info.bannerTitle);

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(19rem,0.9fr)] lg:items-start">
      <div className="flex min-w-0 flex-col gap-4">
        <section className="window min-w-0 p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <IconPlate rgba={info.iconRgba} size={32} empty="No icon" tone={tone} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-xs font-bold text-muted">{info.fileName}</p>
                <span className="rounded-md bg-gold px-2 py-0.5 font-mono text-xs font-extrabold text-ink">
                  {info.unitCode === 2 ? "DSi" : "NDS"}
                </span>
              </div>
              <h2 className="mt-1 text-2xl font-extrabold leading-tight">
                {info.bannerTitle || info.title || "Untitled"}
              </h2>
              <p className="font-mono text-sm font-extrabold text-line">
                {info.gameCode || "----"}
              </p>
              <p className="mt-1 text-sm font-semibold text-muted">
                {formatBytes(info.fileSize)} ·{" "}
                {info.headerCrcOk ? "Header OK" : "Header checksum bad"} · {bannerVersionLabel}
              </p>
            </div>
          </div>

          {info.warnings.length > 0 && (
            <ul className="mt-3 list-disc pl-4 text-sm font-semibold text-muted">
              {info.warnings.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}

          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Action
              icon={<Download className="size-4" />}
              onClick={onEmbeddedRom}
              primary
              disabled={!embedded}
            >
              {embedded ? `Download .${embeddedExt}` : "No ROM inside"}
            </Action>
            <Action
              icon={<Play className="size-4" />}
              onClick={onPlayEmbedded}
              disabled={!embedded}
            >
              Play in browser
            </Action>
            <Action
              icon={<Download className="size-4" />}
              onClick={onIcon}
              disabled={!info.iconRgba}
            >
              Download icon
            </Action>
          </div>

          {embedded && (
            <HashPanel
              hashes={hashes}
              label={`Embedded ${embedded.name} digests`}
              onCopied={onCopied}
            />
          )}
        </section>

        {info.files.length > 0 && (
          <section className="window p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-extrabold">NitroFS files ({info.files.length})</h2>
              {info.files.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllFiles((v) => !v)}
                  className="min-h-9 rounded-lg border-2 border-line/40 bg-line-lite px-2.5 text-xs font-extrabold text-line-deep"
                >
                  {showAllFiles ? "Show fewer" : `Show all ${info.files.length}`}
                </button>
              )}
            </div>

            {info.files.length > 6 && (
              <label className="mt-3 flex items-center gap-2 rounded-lg border-2 border-line/40 bg-line-lite px-3 py-1.5">
                <Search className="size-4 shrink-0 text-line-deep" aria-hidden="true" />
                <span className="sr-only">Filter NitroFS files</span>
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter files by path..."
                  className="w-full bg-transparent text-xs font-bold text-ink placeholder:text-muted focus:outline-none"
                />
              </label>
            )}

            <ul className="mt-3 max-h-72 divide-y divide-line-lite overflow-auto text-sm font-semibold">
              {shownFiles.map((file) => (
                <li
                  key={`${file.name}:${file.start}`}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <span className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-ink">
                    {file.name}
                  </span>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-muted">
                    {formatBytes(file.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onExtractFile(file)}
                    aria-label={`Download ${file.name}`}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-line/40 bg-line-lite px-2 text-xs font-extrabold text-line-deep"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
              {shownFiles.length === 0 && (
                <li className="py-3 text-xs font-semibold text-muted">
                  No NitroFS entries match that filter.
                </li>
              )}
            </ul>
          </section>
        )}
      </div>

      <section className="window p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold">DS Banner Studio</h2>
          <div className="inline-flex rounded-lg border-2 border-line/40 bg-line-lite p-0.5 text-xs font-extrabold">
            <button
              type="button"
              onClick={() => setTone("light")}
              className={
                "rounded-md px-2 py-1 " +
                (tone === "light" ? "bg-field text-line-deep" : "text-muted")
              }
            >
              Light menu
            </button>
            <button
              type="button"
              onClick={() => setTone("dark")}
              className={
                "rounded-md px-2 py-1 " + (tone === "dark" ? "bg-bezel text-field" : "text-muted")
              }
            >
              Dark menu
            </button>
          </div>
        </div>
        <p className="mt-1 text-sm font-semibold text-muted">
          Replace the 32x32 4bpp icon (index 0 transparent) or edit the Home menu label.
          {info.hasDsiAnimatedIcon ? " Updates DSi 0x0103 icon data automatically." : ""}
        </p>

        <HeaderIconFields
          preview={pickedPreview ?? info.iconRgba}
          previewSize={32}
          empty="No icon"
          pickedName={pickedName}
          iconNote={iconNote}
          showFile
          tone={tone}
          onPick={onPick}
          onClearPick={onClearPick}
        />

        <label className="mt-4 block text-xs font-extrabold text-line-deep">
          Menu banner title (written to all language slots)
          <textarea
            rows={2}
            maxLength={128}
            value={bannerTitleDraft}
            onChange={(e) => setBannerTitleDraft(e.target.value)}
            placeholder="Game title shown on DS Home Menu"
            className="mt-1.5 w-full rounded-xl border-2 border-line/50 bg-line-lite px-3 py-2 text-sm font-bold text-ink placeholder:text-muted"
          />
        </label>

        <div className="mt-4">
          <Action
            icon={<Download className="size-4" />}
            onClick={onPatch}
            primary
            disabled={!canPatch}
          >
            Save patched .nds
          </Action>
        </div>
      </section>
    </div>
  );
}
