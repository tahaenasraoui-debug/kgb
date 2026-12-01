import { Download } from "lucide-react";
import { formatBytes } from "@/lib/kgb/format";
import type { CarrierLabel } from "@/lib/kgb/screen";
import { Action, HeaderIconFields, Rgb555Canvas } from "./shared";

export function CarrierPanel({
  label,
  top,
  bottom,
  onPack,
  headerIcon,
  setHeaderIcon,
  usingPicture,
  preview,
  pickedName,
  iconNote,
  showFile,
  onPick,
  onClearPick,
}: {
  label: CarrierLabel;
  top: Uint8Array;
  bottom: Uint8Array;
  onPack: () => void;
  headerIcon: boolean;
  setHeaderIcon: (value: boolean) => void;
  usingPicture: boolean;
  preview: Uint8ClampedArray;
  pickedName: string | null;
  iconNote: string | null;
  showFile: boolean;
  onPick: (file: File) => void;
  onClearPick: () => void;
}) {
  return (
    <section className="window p-4">
      <div className="grid gap-4 lg:grid-cols-[13rem_1fr] lg:items-start">
        <div>
          <p className="font-extrabold text-line">Title card</p>
          <div className="mt-2 rounded-2xl bg-shell p-2">
            <Rgb555Canvas pixels={top} label="DS top screen" />
            <div className="my-1 h-2 rounded-full bg-ink/40" />
            <Rgb555Canvas pixels={bottom} label="DS bottom screen" />
          </div>
        </div>
        <div>
          <h2 className="text-lg font-extrabold">Make a DS file</h2>
          <p className="mt-1 text-sm font-semibold leading-relaxed text-muted">
            {label.title || "This ROM"} is stored inside as rom.gba. The DS shows the card on the left. It does not play the GBA game.
          </p>
          <p className="mt-2 text-xs font-bold text-muted">
            {label.gameCode || "----"} · {formatBytes(label.bytes)} · {label.checksumOk ? "header OK" : "header checksum bad"}
          </p>
          <label className="mt-4 flex min-h-11 items-start gap-3 text-sm font-bold">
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
                  ? "The DS menu will show this picture, in 16 colors."
                  : "Off uses a simple icon with the game code."}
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
          <div className="mt-4">
            <Action icon={<Download className="size-4" />} onClick={onPack} primary>
              Download .nds
            </Action>
          </div>
        </div>
      </div>
    </section>
  );
}
