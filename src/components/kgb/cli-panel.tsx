export function CliPanel({
  script,
  copied,
  onCopy,
}: {
  script: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <section className="window overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-4 border-line-lite px-4 py-3">
        <div>
          <h2 className="font-extrabold">kgb.py</h2>
          <p className="text-xs font-semibold text-muted">
            Zero-dependency Python 3 CLI for GBA/GB/GBC CIAs, NDS extraction, DS carrier packing,
            and batch folders.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onCopy} className="btn btn-ghost">
            {copied ? "Copied" : "Copy"}
          </button>
          <a href="/kgb.py" download="kgb.py" className="btn btn-primary">
            Download
          </a>
        </div>
      </header>
      <div className="grid gap-1 border-b-4 border-line-lite bg-line-lite/50 px-4 py-3 font-mono text-xs font-semibold leading-relaxed text-line-deep">
        <p>python3 kgb.py game.cia -o ./out --trim-ff</p>
        <p>python3 kgb.py gb_vc.cia *.cia -o ./out --pack-nds</p>
        <p>python3 kgb.py cart.nds -o ./out --extract-all</p>
      </div>
      <pre className="max-h-[28rem] overflow-auto px-4 py-3 font-mono text-xs leading-relaxed">
        {script || "Loading..."}
      </pre>
    </section>
  );
}
