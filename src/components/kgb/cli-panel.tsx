const EXAMPLES: [string, string][] = [
  ["Extract one game and cut its padding", "python3 kgb.py game.cia -o ./out --trim-ff"],
  ["Extract a folder and make DS files too", "python3 kgb.py *.cia -o ./out --pack-nds"],
  ["Take everything out of a DS file", "python3 kgb.py cart.nds -o ./out --extract-all"],
];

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
    <section>
      <h1 className="text-4xl font-bold tracking-tight">Use KGB from a terminal</h1>
      <p className="mt-3 max-w-[65ch] text-soft">
        One Python file with nothing to install. It does the same extraction as this page and suits
        large folders. Needs Python 3.10 or newer.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a href="/kgb.py" download="kgb.py" className="btn btn-blue">
          Download kgb.py
        </a>
        <button type="button" onClick={onCopy} className="btn btn-plain">
          {copied ? "Copied" : "Copy the script"}
        </button>
      </div>
      <p className="mt-4 max-w-[65ch] text-soft">
        To make GB and GBC games playable on a DS, put{" "}
        <a href="/ds-player.bin" download="ds-player.bin" className="font-semibold underline">
          ds-player.bin
        </a>{" "}
        in the same folder as the script.
      </p>
      <dl className="mt-10 max-w-3xl">
        {EXAMPLES.map(([what, command]) => (
          <div key={command} className="border-t border-rule py-4">
            <dt className="font-semibold">{what}</dt>
            <dd className="mt-1 font-mono text-sm break-all text-soft">{command}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mt-8 text-xl font-bold">Source</h2>
      <pre
        tabIndex={0}
        className="mt-3 max-h-[32rem] overflow-auto rounded-lg bg-white p-5 font-mono text-[0.8125rem] leading-relaxed"
      >
        {script || "Loading…"}
      </pre>
    </section>
  );
}
