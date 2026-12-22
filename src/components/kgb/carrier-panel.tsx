import { Download } from "lucide-react";
import { HeaderIconFields, Rgb555Canvas } from "./shared";

export function CarrierPanel({
  runsGame,
  bigSave,
  embedName,
  top,
  bottom,
  onPack,
  packing,
  headerIcon,
  setHeaderIcon,
  preview,
  pickedName,
  iconNote,
  customTitle,
  setCustomTitle,
  customCode,
  setCustomCode,
  customMaker,
  setCustomMaker,
  onPick,
  onClearPick,
}: {
  /** The game runs on a DS. Otherwise the file only shows a title card. */
  runsGame: boolean;
  /** The game saves more than the 8 KB that melonDS offers. */
  bigSave: boolean;
  embedName: string;
  top: Uint8Array;
  bottom: Uint8Array;
  onPack: () => void;
  packing: boolean;
  headerIcon: boolean;
  setHeaderIcon: (value: boolean) => void;
  preview: Uint8ClampedArray;
  pickedName: string | null;
  iconNote: string | null;
  customTitle: string;
  setCustomTitle: (value: string) => void;
  customCode: string;
  setCustomCode: (value: string) => void;
  customMaker: string;
  setCustomMaker: (value: string) => void;
  onPick: (file: File) => void;
  onClearPick: () => void;
}) {
  return (
    <section className="min-w-0">
      <h2 className="text-xl font-bold">DS file</h2>
      {runsGame ? (
        <div className="mt-1.5 grid max-w-[60ch] gap-2 text-soft">
          <p>
            Plays the game in a DS emulator or on a flashcart. The emulator it needs is built in.
            Tested in melonDS, but not on a real DS yet.
          </p>
          {bigSave && (
            <p>
              This game can’t save in melonDS, which gives these files too little space. On a
              flashcart, it saves to the SD card.
            </p>
          )}
        </div>
      ) : (
        <>
          <p className="mt-1.5 max-w-[60ch] text-soft">
            Shows this title card on a DS and keeps the ROM inside as {embedName}. It doesn’t run
            the game on the DS.
          </p>
          <div className="mt-5 grid w-70 gap-3 rounded-lg bg-graphite-deep p-3">
            <Rgb555Canvas pixels={top} label="DS top screen" />
            <Rgb555Canvas pixels={bottom} label="DS bottom screen" />
          </div>
        </>
      )}

      <div className="mt-5 grid max-w-md grid-cols-2 gap-x-3 gap-y-4">
        <label className="col-span-2 text-sm font-semibold">
          Title
          <input
            type="text"
            maxLength={24}
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            className="field mt-1.5 text-base font-normal"
          />
        </label>
        {!runsGame && (
          <>
            <label className="text-sm font-semibold">
              Game code
              <input
                type="text"
                maxLength={4}
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                className="field mt-1.5 text-base font-normal"
              />
            </label>
            <label className="text-sm font-semibold">
              Maker code
              <input
                type="text"
                maxLength={2}
                value={customMaker}
                onChange={(e) => setCustomMaker(e.target.value.toUpperCase())}
                className="field mt-1.5 text-base font-normal"
              />
            </label>
          </>
        )}
      </div>

      <div className="mt-5">
        <HeaderIconFields
          preview={preview}
          previewSize={32}
          empty="No icon"
          pickedName={pickedName}
          iconNote={iconNote}
          onPick={onPick}
          onClearPick={onClearPick}
        />
        <label className="mt-2 flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={headerIcon}
            onChange={(event) => setHeaderIcon(event.target.checked)}
            className="size-5"
          />
          Use the picture as the DS menu icon
        </label>
      </div>

      <button type="button" className="btn btn-graphite mt-4" onClick={onPack} disabled={packing}>
        <Download className="size-4" aria-hidden="true" />
        {packing ? "Making .nds…" : "Download .nds"}
      </button>
    </section>
  );
}
