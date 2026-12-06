import { Copy, Download, FileCode2, Play } from "lucide-react";
import { dossierLog, formatBytes, ghostingLabel, hex } from "@/lib/kgb/format";
import type { RomHashes } from "@/lib/kgb/hash";
import type { Dossier } from "@/lib/kgb/types";
import { Action, HashPanel, IconPlate, LutStrip, Stat } from "./shared";

export function CiaView({
  dossier,
  trim,
  setTrim,
  trimmedCount,
  outSize,
  hashes,
  onRom,
  onJson,
  onFooter,
  onIcon,
  onPlay,
  onCopied,
}: {
  dossier: Dossier;
  trim: boolean;
  setTrim: (value: boolean) => void;
  trimmedCount: number;
  outSize: number;
  hashes: RomHashes | null;
  onRom: () => void;
  onJson: () => void;
  onFooter: () => void;
  onIcon: () => void;
  onPlay: () => void;
  onCopied?: (msg: string) => void;
}) {
  const log = dossierLog(dossier);
  const offsets: [string, string][] =
    dossier.system === "gba"
      ? [
          ["CIA header", hex(dossier.offsets.ciaHeader)],
          ["NCCH", hex(dossier.offsets.ncch)],
          ["ExeFS", hex(dossier.offsets.exefs)],
          ["ROM start", hex(dossier.offsets.romStartInCode)],
          [
            "ROM in file",
            dossier.offsets.romInFile !== null ? hex(dossier.offsets.romInFile) : "BLZ compressed",
          ],
          [".CAA footer", hex(dossier.offsets.footerInCode)],
          ["Icon", dossier.offsets.iconInFile >= 0 ? hex(dossier.offsets.iconInFile) : "None"],
        ]
      : [
          ["CIA header", hex(dossier.offsets.ciaHeader)],
          ["NCCH", hex(dossier.offsets.ncch)],
          ["ExeFS", hex(dossier.offsets.exefs)],
          ["RomFS", hex(dossier.offsets.romfs)],
          ["Source", dossier.romSource],
          ["Icon", dossier.offsets.iconInFile >= 0 ? hex(dossier.offsets.iconInFile) : "None"],
        ];

  const romTitle = dossier.smdh?.short || dossier.gba?.title || dossier.gb?.title || "Untitled";
  const romCode =
    dossier.gba?.gameCode || dossier.gb?.manufacturerCode || dossier.productCode || "----";
  const checksumOk = dossier.gba ? dossier.gba.checksumOk : (dossier.gb?.checksumOk ?? false);
  const saveSummary = dossier.caa
    ? dossier.caa.save.name
    : dossier.gb
      ? dossier.gb.cartridgeTypeName
      : "None";
  const saveDetail = dossier.caa
    ? dossier.caa.save.rtc
      ? "Has a clock"
      : "No clock"
    : dossier.gb
      ? dossier.gb.ramSizeBytes > 0
        ? `SRAM ${formatBytes(dossier.gb.ramSizeBytes)}`
        : "No cartridge RAM"
      : "";
  const extraLabel = dossier.caa ? "Screen fix" : "System";
  const extraValue = dossier.caa
    ? ghostingLabel(dossier.caa.lcdGhosting)
    : dossier.gb?.cgbOnly
      ? "Game Boy Color"
      : dossier.gb?.cgbSupported
        ? "Dual GB / GBC"
        : "Game Boy";
  const extraDetail = dossier.caa
    ? dossier.caa.magicOk
      ? "Footer found"
      : "Footer missing"
    : dossier.romfsPath || dossier.romSource;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {dossier.encrypted && (
        <p className="window px-4 py-3 text-sm font-bold text-red">
          This CIA looks encrypted (NoCrypto clear). Decrypt with GodMode9 if the ROM bytes are
          unusable.
        </p>
      )}

      <section className="window min-w-0 p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <IconPlate rgba={dossier.iconRgba} size={48} empty="No icon" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-xs font-bold text-muted">{dossier.fileName}</p>
              <span className="rounded-md bg-gold px-2 py-0.5 font-mono text-xs font-extrabold text-ink uppercase">
                {dossier.system}
              </span>
            </div>
            <h2 className="mt-1 text-2xl font-extrabold leading-tight">{romTitle}</h2>
            <p className="font-mono text-sm font-extrabold text-line">{romCode}</p>
            <p className="mt-2 text-sm font-semibold text-muted">
              {dossier.smdh?.publisher || "Publisher unknown"}
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Stat
            label="ROM"
            value={formatBytes(outSize)}
            detail={checksumOk ? "Header OK" : "Header checksum bad"}
          />
          <Stat
            label={dossier.caa ? "Save" : "Cartridge"}
            value={saveSummary}
            detail={saveDetail}
          />
          <Stat label={extraLabel} value={extraValue} detail={extraDetail} />
        </div>
      </section>

      <section className="window min-w-0 p-4">
        {dossier.system === "gba" && (
          <label className="flex min-h-11 items-start gap-3 text-sm font-bold">
            <input
              type="checkbox"
              checked={trim}
              onChange={(event) => setTrim(event.target.checked)}
              className="mt-1 size-5 accent-red"
            />
            <span>
              Cut empty padding off the end
              <span className="mt-0.5 block font-semibold text-muted">
                {trimmedCount > 0
                  ? `${formatBytes(trimmedCount)} of 0xFF. The download becomes ${formatBytes(outSize)}.`
                  : "This ROM has no padding to cut."}
              </span>
            </span>
          </label>
        )}
        <div
          className={
            (dossier.system === "gba" ? "mt-4 " : "") + "grid grid-cols-1 gap-2 sm:grid-cols-3"
          }
        >
          <Action icon={<Download className="size-4" />} onClick={onRom} primary>
            Download .{dossier.system}
          </Action>
          <Action icon={<Play className="size-4" />} onClick={onPlay}>
            Play in browser
          </Action>
          <Action
            icon={<Download className="size-4" />}
            onClick={onIcon}
            disabled={!dossier.iconRgba}
          >
            Download icon
          </Action>
        </div>
        <HashPanel hashes={hashes} onCopied={onCopied} />
      </section>

      <details className="window px-4 py-3">
        <summary className="font-extrabold">Save config and offsets</summary>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {offsets.map(([label, value]) => (
            <div key={label} className="rounded-lg bg-line-lite px-3 py-2">
              <p className="text-xs font-bold text-muted">{label}</p>
              <p className="font-mono text-sm font-extrabold tabular-nums text-line-deep">
                {value}
              </p>
            </div>
          ))}
        </div>
        {dossier.caa && (
          <>
            <LutStrip lut={dossier.caa.videoLut} />
            <p className="mt-3 text-xs font-semibold leading-relaxed text-muted">
              {dossier.caa.save.alias}. Sleep combo {hex(dossier.caa.sleepCombo, 4)}.
            </p>
          </>
        )}
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold text-line-deep">Extraction log</p>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard
                ?.writeText(log.join("\n"))
                .then(() => onCopied?.("Copied extraction log"))
                .catch(() => {});
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-line/40 bg-line-lite px-2.5 text-xs font-extrabold text-line-deep"
          >
            <Copy className="size-3.5" aria-hidden="true" />
            Copy log
          </button>
        </div>
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-line-lite p-3 font-mono text-xs leading-relaxed">
          {log.join("\n")}
        </pre>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Action icon={<FileCode2 className="size-4" />} onClick={onJson}>
            Download metadata JSON
          </Action>
          {dossier.caa && (
            <Action icon={<Download className="size-4" />} onClick={onFooter}>
              Download footer
            </Action>
          )}
        </div>
      </details>
    </div>
  );
}
