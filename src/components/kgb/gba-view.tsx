import { Download, Play } from "lucide-react";
import { formatBytes, hex } from "@/lib/kgb/format";
import type { GbHeader } from "@/lib/kgb/gb";
import { readGbaHeader } from "@/lib/kgb/gba";
import type { RomHashes } from "@/lib/kgb/hash";
import type { RomSystem } from "@/lib/kgb/types";
import { Action, HashPanel, Stat } from "./shared";

export function GbaView({
  fileName,
  rom,
  system = "gba",
  gbHeader,
  hashes,
  onDownload,
  onPlay,
  onCopied,
}: {
  fileName: string;
  rom: Uint8Array;
  system?: RomSystem;
  gbHeader?: GbHeader | null;
  hashes: RomHashes | null;
  onDownload?: () => void;
  onPlay?: () => void;
  onCopied?: (msg: string) => void;
}) {
  const gba = system === "gba" ? readGbaHeader(rom) : null;
  const title = gba?.title || gbHeader?.title || "Untitled";
  const code =
    gba?.gameCode ||
    gbHeader?.manufacturerCode ||
    (system === "gbc" ? "GBC" : system === "gb" ? "DMG" : "----");

  return (
    <section className="window min-w-0 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="truncate text-xs font-bold text-muted">{fileName}</p>
        <span className="rounded-md bg-gold px-2 py-0.5 font-mono text-xs font-extrabold text-ink uppercase">
          {system}
        </span>
      </div>
      <h2 className="mt-1 text-2xl font-extrabold">{title}</h2>
      <p className="font-mono text-sm font-extrabold text-line">{code}</p>

      {gba ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Stat label="Size" value={formatBytes(rom.length)} detail={hex(rom.length)} />
          <Stat
            label="Header"
            value={gba.checksumOk ? "OK" : "Bad checksum"}
            detail={`Maker ${gba.maker || "--"}`}
          />
          <Stat
            label="Logo"
            value={gba.logoOk ? "Present" : "Missing"}
            detail={gba.logoOk ? "Looks like a GBA ROM" : "Still packable"}
          />
        </div>
      ) : gbHeader ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Stat
            label="Size"
            value={formatBytes(rom.length)}
            detail={
              gbHeader.cgbOnly
                ? "CGB only"
                : gbHeader.cgbSupported
                  ? "Dual GB / GBC"
                  : "Original GB"
            }
          />
          <Stat
            label="Mapper"
            value={gbHeader.cartridgeTypeName}
            detail={
              gbHeader.ramSizeBytes > 0 ? `RAM ${formatBytes(gbHeader.ramSizeBytes)}` : "No RAM"
            }
          />
          <Stat
            label="Checksums"
            value={gbHeader.checksumOk ? "Header OK" : "Bad header"}
            detail={gbHeader.globalChecksumOk ? "Global OK" : "Global mismatch"}
          />
        </div>
      ) : null}

      {(onDownload || onPlay) && (
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {onPlay && (
            <Action icon={<Play className="size-4" />} onClick={onPlay} primary>
              Play in browser
            </Action>
          )}
          {onDownload && (
            <Action icon={<Download className="size-4" />} onClick={onDownload}>
              Download .{system}
            </Action>
          )}
        </div>
      )}

      <HashPanel hashes={hashes} onCopied={onCopied} />
    </section>
  );
}
