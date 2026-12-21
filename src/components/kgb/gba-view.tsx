import { formatBytes } from "@/lib/kgb/format";
import type { GbHeader } from "@/lib/kgb/gb";
import { readGbaHeader } from "@/lib/kgb/gba";
import type { RomHashes } from "@/lib/kgb/hash";
import type { RomSystem } from "@/lib/kgb/types";
import { RomActions } from "./cia-view";
import { gbFacts, SYSTEM_NAMES } from "./games";
import { Facts, GameHeading, HashPanel, type Fact } from "./shared";

export function GbaView({
  fileName,
  rom,
  system,
  gbHeader,
  hashes,
  onDownload,
  onPlay,
  onCopied,
}: {
  fileName: string;
  rom: Uint8Array;
  system: RomSystem;
  gbHeader?: GbHeader;
  hashes: RomHashes | null;
  onDownload: () => void;
  onPlay: () => void;
  onCopied?: (msg: string) => void;
}) {
  const gba = system === "gba" ? readGbaHeader(rom) : null;
  const checksumOk = gba?.checksumOk ?? gbHeader?.checksumOk ?? false;
  const facts: Fact[] = [
    ["ROM", `${SYSTEM_NAMES[system]}, ${formatBytes(rom.length)}`],
    ["Game code", gba?.gameCode || gbHeader?.manufacturerCode || "None"],
    ["Header", checksumOk ? "Checksum matches" : "Checksum doesn’t match"],
    ...(gba ? ([["Maker code", gba.maker || "None"]] as Fact[]) : []),
    ...(gbHeader ? gbFacts(gbHeader) : []),
  ];

  return (
    <section className="min-w-0">
      <GameHeading title={gba?.title || gbHeader?.title || "Untitled"} fileName={fileName} />
      <RomActions extension={system} onDownload={onDownload} onPlay={onPlay} />
      <div className="mt-6">
        <Facts rows={facts} />
        <HashPanel hashes={hashes} onCopied={onCopied} />
        <div className="border-t border-rule" />
      </div>
    </section>
  );
}
