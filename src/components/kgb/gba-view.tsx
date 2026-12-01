import { formatBytes, hex } from "@/lib/kgb/format";
import { readGbaHeader } from "@/lib/kgb/gba";
import { Stat } from "./shared";

export function GbaView({ fileName, rom, sha }: { fileName: string; rom: Uint8Array; sha: string }) {
  const header = readGbaHeader(rom);
  return (
    <section className="window p-4">
      <p className="truncate text-xs font-bold text-muted">{fileName}</p>
      <h2 className="mt-1 text-2xl font-extrabold">{header.title || "Untitled"}</h2>
      <p className="font-extrabold text-line">{header.gameCode || "----"}</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Stat label="Size" value={formatBytes(rom.length)} detail={hex(rom.length)} />
        <Stat label="Header" value={header.checksumOk ? "OK" : "Bad checksum"} detail={`Maker ${header.maker || "--"}`} />
        <Stat label="Logo" value={header.logoOk ? "Present" : "Missing"} detail={header.logoOk ? "Looks like a GBA ROM" : "Still packable"} />
      </div>
      <p className="mt-3 break-all text-xs font-semibold text-muted">SHA-256 {sha || "Computing..."}</p>
    </section>
  );
}
