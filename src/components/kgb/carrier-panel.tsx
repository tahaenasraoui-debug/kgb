import { Download } from "lucide-react";
import { formatBytes } from "@/lib/kgb/format";
import type { CarrierLabel } from "@/lib/kgb/screen";
import { Action, HeaderIconFields, Rgb555Canvas } from "./shared";

export function CarrierPanel({
  label,
  top,
  bottom,
  onPack,
  packing,
  headerIcon,
  setHeaderIcon,
  usingPicture,
  preview,
  pickedName,
  iconNote,
  showFile,
  customTitle,
  setCustomTitle,
  customCode,
  setCustomCode,
  customMaker,
  setCustomMaker,
  onPick,
  onClearPick,
}: {
  label: CarrierLabel;
  top: Uint8Array;
  bottom: Uint8Array;
  onPack: () => void;
  packing?: boolean;
  headerIcon: boolean;
  setHeaderIcon: (value: boolean) => void;
  usingPicture: boolean;
  preview: Uint8ClampedArray;
  pickedName: string | null;
  iconNote: string | null;
  showFile: boolean;
  customTitle: string;
  setCustomTitle: (value: string) => void;
  customCode: string;
  setCustomCode: (value: string) => void;
  customMaker: string;
  setCustomMaker: (value: string) => void;
  onPick: (file: File) => void;
  onClearPick: () => void;
}) {
  const embedName = label.embedName || "rom.gba";

  return (
    <section className="window min-w-0 p-4">
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-extrabold">Pack DS title card</h2>
          <p className="mt-1 text-sm font-semibold leading-relaxed text-muted">
            Stores {label.title || "this ROM"} inside NitroFS as{" "}
            <code className="font-mono text-line-deep">{embedName}</code>. Booting on DS shows the
            dual-screen card below.
          </p>
          <p className="mt-1.5 font-mono text-xs font-bold text-muted">
            {label.gameCode || "----"} · {formatBytes(label.bytes)} ·{" "}
            {label.checksumOk ? "header OK" : "header checksum bad"}
          </p>
        </div>

        <div className="mx-auto w-full max-w-[14.5rem] rounded-2xl bg-shell p-2.5">
          <Rgb555Canvas pixels={top} label="DS top screen" />
          <div className="my-1.5 h-2 rounded-full bg-ink/40" />
          <Rgb555Canvas pixels={bottom} label="DS bottom screen" />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="text-xs font-extrabold text-line-deep sm:col-span-2">
            Card title
            <input
              type="text"
              maxLength={24}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border-2 border-line/45 bg-line-lite px-2.5 py-1.5 text-sm font-bold text-ink"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-extrabold text-line-deep">
              Code
              <input
                type="text"
                maxLength={4}
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border-2 border-line/45 bg-line-lite px-2 py-1.5 font-mono text-sm font-bold uppercase text-ink"
              />
            </label>
            <label className="text-xs font-extrabold text-line-deep">
              Maker
              <input
                type="text"
                maxLength={2}
                value={customMaker}
                onChange={(e) => setCustomMaker(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border-2 border-line/45 bg-line-lite px-2 py-1.5 font-mono text-sm font-bold uppercase text-ink"
              />
            </label>
          </div>
        </div>

        <label className="flex min-h-11 items-start gap-3 text-sm font-bold">
          <input
            type="checkbox"
            checked={headerIcon}
            onChange={(event) => setHeaderIcon(event.target.checked)}
            className="mt-1 size-5 accent-red"
          />
          <span>
            Use a picture as the menu icon
            <span className="mt-0.5 block font-semibold text-muted">
              {headerIcon && usingPicture
                ? "The DS menu will show this picture (15 colors + transparent index 0)."
                : "Off uses a clean text seal with the game code."}
            </span>
          </span>
        </label>

        <HeaderIconFields
          preview={preview}
          previewSize={32}
          empty="Icon"
          pickedName={showFile ? pickedName : null}
          iconNote={iconNote}
          showFile={showFile}
          onPick={onPick}
          onClearPick={onClearPick}
        />

        <Action icon={<Download className="size-4" />} onClick={onPack} primary disabled={packing}>
          {packing ? "Packing .nds..." : "Download .nds"}
        </Action>
      </div>
    </section>
  );
}
