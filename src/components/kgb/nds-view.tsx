import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { formatBytes } from "@/lib/kgb/format";
import type { RomHashes } from "@/lib/kgb/hash";
import type { NdsFile, NdsInfo } from "@/lib/kgb/nds";
import { RomActions } from "./cia-view";
import { Facts, GameHeading, HashPanel, HeaderIconFields, IconPlate } from "./shared";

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
  const banner = info.hasDsiAnimatedIcon
    ? "Animated DSi icon"
    : info.bannerVersion > 0
      ? `Version ${info.bannerVersion & 0xff}`
      : "None";
  const canPatch =
    Boolean(pickedName) ||
    (bannerTitleDraft.trim().length > 0 && bannerTitleDraft.trim() !== info.bannerTitle);

  return (
    <div className="grid min-w-0 gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <section className="min-w-0">
        <GameHeading
          icon={<IconPlate rgba={info.iconRgba} size={32} empty="No icon" tone={tone} />}
          title={info.bannerTitle || info.title || "Untitled"}
          fileName={info.fileName}
        />
        {info.warnings.map((note) => (
          <p key={note} className="mt-4 font-semibold text-red-deep">
            {note}
          </p>
        ))}
        {embedded ? (
          <RomActions extension={embeddedExt} onDownload={onEmbeddedRom} onPlay={onPlayEmbedded}>
            {info.iconRgba && (
              <button type="button" className="link min-h-11 px-1" onClick={onIcon}>
                Save icon
              </button>
            )}
          </RomActions>
        ) : (
          <p className="mt-5 text-soft">
            There’s no GBA, GB or GBC ROM inside this file. You can still change its icon and title.
          </p>
        )}
        <div className="mt-6">
          <Facts
            rows={[
              ["Type", `${info.unitCode === 2 ? "DSi" : "DS"}, ${formatBytes(info.fileSize)}`],
              ["Game code", info.gameCode || "None"],
              ["Header", info.headerCrcOk ? "Checksum matches" : "Checksum doesn’t match"],
              ["Menu banner", banner],
            ]}
          />
          {embedded && (
            <HashPanel
              hashes={hashes}
              label={`Checksums for ${embedded.name}`}
              onCopied={onCopied}
            />
          )}
          <div className="border-t border-rule" />
        </div>

        {info.files.length > 0 && (
          <div className="mt-10">
            <h3 className="text-xl font-bold">
              {info.files.length === 1 ? "1 file inside" : `${info.files.length} files inside`}
            </h3>
            {info.files.length > 6 && (
              <input
                type="search"
                aria-label="Find a file"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Find a file"
                className="field mt-3"
              />
            )}
            <ul className="mt-3 max-h-80 overflow-auto">
              {shownFiles.map((file) => (
                <li
                  key={`${file.name}:${file.start}`}
                  className="flex items-center gap-3 border-t border-rule"
                >
                  <span className="min-w-0 flex-1 font-mono text-sm break-all">{file.name}</span>
                  <span className="shrink-0 text-sm tabular-nums text-soft">
                    {formatBytes(file.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onExtractFile(file)}
                    aria-label={`Download ${file.name}`}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-soft hover:bg-tint hover:text-ink"
                  >
                    <Download className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
              {shownFiles.length === 0 && (
                <li className="py-3 text-soft">No file name contains “{filter}”.</li>
              )}
            </ul>
            {filteredFiles.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllFiles((v) => !v)}
                className="link min-h-11"
              >
                {showAllFiles ? "Show fewer" : `Show all ${filteredFiles.length}`}
              </button>
            )}
          </div>
        )}
      </section>

      <section className="min-w-0">
        <h2 className="text-xl font-bold">Change the DS menu icon and title</h2>
        <div className="mt-5">
          <HeaderIconFields
            preview={pickedPreview ?? info.iconRgba}
            previewSize={32}
            empty="No icon"
            pickedName={pickedName}
            iconNote={iconNote}
            tone={tone}
            onPick={onPick}
            onClearPick={onClearPick}
          />
          <label className="mt-2 flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              checked={tone === "dark"}
              onChange={(e) => setTone(e.target.checked ? "dark" : "light")}
              className="size-5"
            />
            Preview on a dark menu
          </label>
        </div>
        <label className="mt-3 block text-sm font-semibold">
          Menu title, used for every language
          <textarea
            rows={2}
            maxLength={128}
            value={bannerTitleDraft}
            onChange={(e) => setBannerTitleDraft(e.target.value)}
            className="field mt-1.5 text-base font-normal"
          />
        </label>
        <button
          type="button"
          className="btn btn-graphite mt-4"
          onClick={onPatch}
          disabled={!canPatch}
        >
          <Download className="size-4" aria-hidden="true" />
          Download changed .nds
        </button>
      </section>
    </div>
  );
}
