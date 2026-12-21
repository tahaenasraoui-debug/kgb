import type { ReactNode } from "react";
import { Copy, Download, Play } from "lucide-react";
import { dossierLog, formatBytes, ghostingLabel, hex } from "@/lib/kgb/format";
import type { RomHashes } from "@/lib/kgb/hash";
import type { Dossier } from "@/lib/kgb/types";
import { gbFacts, SYSTEM_NAMES } from "./games";
import {
  Disclosure,
  Facts,
  GameHeading,
  HashPanel,
  IconPlate,
  LutStrip,
  type Fact,
} from "./shared";

export function RomActions({
  extension,
  onDownload,
  onPlay,
  children,
}: {
  extension: string;
  onDownload: () => void;
  onPlay: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      <button type="button" className="btn btn-red" onClick={onDownload}>
        <Download className="size-4" aria-hidden="true" />
        Download .{extension}
      </button>
      <button type="button" className="btn btn-plain" onClick={onPlay}>
        <Play className="size-4" aria-hidden="true" />
        Play
      </button>
      {children}
    </div>
  );
}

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
  const { offsets, caa } = dossier;
  const icon: Fact = ["Icon", offsets.iconInFile >= 0 ? hex(offsets.iconInFile) : "None"];
  const offsetRows: Fact[] = [
    ["CIA header", hex(offsets.ciaHeader)],
    ["NCCH", hex(offsets.ncch)],
    ["ExeFS", hex(offsets.exefs)],
    ...((dossier.system === "gba"
      ? [
          ["ROM start", hex(offsets.romStartInCode)],
          ["ROM in file", offsets.romInFile !== null ? hex(offsets.romInFile) : "BLZ compressed"],
          [".CAA footer", hex(offsets.footerInCode)],
        ]
      : [
          ["RomFS", hex(offsets.romfs)],
          ["Source", dossier.romfsPath || dossier.romSource],
        ]) as Fact[]),
    icon,
  ];

  const title = dossier.smdh?.short || dossier.gba?.title || dossier.gb?.title || "Untitled";
  const code = dossier.gba?.gameCode || dossier.gb?.manufacturerCode || dossier.productCode;
  const checksumOk = dossier.gba?.checksumOk ?? dossier.gb?.checksumOk ?? false;
  const facts: Fact[] = [
    ["ROM", `${SYSTEM_NAMES[dossier.system]}, ${formatBytes(outSize)}`],
    ["Game code", code || "None"],
    ["Header", checksumOk ? "Checksum matches" : "Checksum doesn’t match"],
    ...(caa
      ? ([
          ["Save type", caa.save.name],
          ["Screen ghosting", ghostingLabel(caa.lcdGhosting).replace(/^./, (c) => c.toUpperCase())],
        ] as Fact[])
      : dossier.gb
        ? gbFacts(dossier.gb)
        : []),
  ];

  return (
    <section className="min-w-0">
      <GameHeading
        icon={<IconPlate rgba={dossier.iconRgba} size={48} empty="No icon" />}
        title={title}
        detail={dossier.smdh?.publisher || undefined}
        fileName={dossier.fileName}
      />
      {dossier.encrypted && (
        <p className="mt-5 font-semibold text-red-deep">
          This file looks encrypted, so the ROM may not work. Decrypt it with GodMode9 on your
          console, then add it again.
        </p>
      )}
      <RomActions extension={dossier.system} onDownload={onRom} onPlay={onPlay}>
        {dossier.iconRgba && (
          <button type="button" className="link min-h-11 px-1" onClick={onIcon}>
            Save icon
          </button>
        )}
      </RomActions>
      {dossier.system === "gba" && trimmedCount > 0 && (
        <label className="mt-4 flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={trim}
            onChange={(event) => setTrim(event.target.checked)}
            className="size-5"
          />
          Cut {formatBytes(trimmedCount)} of empty padding off the end
        </label>
      )}
      <div className="mt-6">
        <Facts rows={facts} />
        <HashPanel hashes={hashes} onCopied={onCopied} />
        <Disclosure title="Offsets and extraction log">
          <Facts rows={offsetRows} mono />
          {caa && (
            <div className="mt-4">
              <LutStrip lut={caa.videoLut} />
              <p className="mt-2 text-sm text-soft">
                Screen color table. Save alias {caa.save.alias}, sleep combo{" "}
                {hex(caa.sleepCombo, 4)}.
              </p>
            </div>
          )}
          <pre
            tabIndex={0}
            className="mt-4 max-h-64 overflow-auto rounded-lg bg-white p-4 font-mono text-[0.8125rem] leading-relaxed"
          >
            {log.join("\n")}
          </pre>
          <div className="mt-2 flex flex-wrap gap-x-5">
            <button
              type="button"
              className="link inline-flex min-h-11 items-center gap-1.5 text-sm"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(log.join("\n"))
                  .then(() => onCopied?.("Copied extraction log"))
                  .catch(() => {});
              }}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              Copy log
            </button>
            <button type="button" className="link min-h-11 text-sm" onClick={onJson}>
              Save details as JSON
            </button>
            {caa && (
              <button type="button" className="link min-h-11 text-sm" onClick={onFooter}>
                Save .CAA footer
              </button>
            )}
          </div>
        </Disclosure>
        <div className="border-t border-rule" />
      </div>
    </section>
  );
}
