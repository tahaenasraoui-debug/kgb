import { Download } from "lucide-react";
import { formatBytes } from "@/lib/kgb/format";
import type { NdsInfo } from "@/lib/kgb/nds";
import { Action, HeaderIconFields, IconPlate } from "./shared";

export function NdsView({
  info,
  sha,
  onGba,
  onIcon,
  pickedName,
  pickedPreview,
  iconNote,
  onPick,
  onClearPick,
  onPatch,
}: {
  info: NdsInfo;
  sha: string;
  onGba: () => void;
  onIcon: () => void;
  pickedName: string | null;
  pickedPreview: Uint8ClampedArray | null;
  iconNote: string | null;
  onPick: (file: File) => void;
  onClearPick: () => void;
  onPatch: () => void;
}) {
  const shown = info.files.slice(0, 8);
  return (
    <div className="flex flex-col gap-4">
      <section className="window p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <IconPlate rgba={info.iconRgba} size={32} empty="No icon" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-muted">{info.fileName}</p>
            <h2 className="mt-1 text-2xl font-extrabold leading-tight">{info.bannerTitle || info.title || "Untitled"}</h2>
            <p className="font-extrabold text-line">{info.gameCode || "----"}</p>
            <p className="mt-1 text-sm font-semibold text-muted">
              {info.unitCode === 2 ? "DSi" : "DS"} · {formatBytes(info.fileSize)} · {info.headerCrcOk ? "header OK" : "header checksum bad"}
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
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Action icon={<Download className="size-4" />} onClick={onGba} primary disabled={!info.gba}>
            {info.gba ? "Download .gba" : "No GBA ROM inside"}
          </Action>
          <Action icon={<Download className="size-4" />} onClick={onIcon} disabled={!info.iconRgba}>
            Download icon
          </Action>
        </div>
        {info.gba && <p className="mt-3 break-all text-xs font-semibold text-muted">GBA SHA-256 {sha || "Computing..."}</p>}
      </section>

      {shown.length > 0 && (
        <section className="window p-4">
          <h2 className="font-extrabold">Files inside</h2>
          <ul className="mt-2 divide-y divide-line-lite text-sm font-semibold">
            {shown.map((file) => (
              <li key={`${file.name}:${file.start}`} className="flex items-baseline justify-between gap-3 py-2">
                <span className="break-all">{file.name}</span>
                <span className="shrink-0 text-xs text-muted">{formatBytes(file.size)}</span>
              </li>
            ))}
          </ul>
          {info.files.length > shown.length && (
            <p className="mt-2 text-xs font-semibold text-muted">{info.files.length - shown.length} more files.</p>
          )}
        </section>
      )}

      <section className="window p-4">
        <h2 className="font-extrabold">Menu icon</h2>
        <p className="mt-1 text-sm font-semibold text-muted">Pick a picture. It becomes the 32×32 icon on the DS menu.</p>
        <HeaderIconFields
          preview={pickedPreview ?? info.iconRgba}
          previewSize={32}
          empty="No icon"
          pickedName={pickedName}
          iconNote={iconNote}
          showFile
          onPick={onPick}
          onClearPick={onClearPick}
        />
        <div className="mt-4">
          <Action icon={<Download className="size-4" />} onClick={onPatch} primary disabled={!pickedName}>
            Save DS file with this icon
          </Action>
        </div>
      </section>
    </div>
  );
}
