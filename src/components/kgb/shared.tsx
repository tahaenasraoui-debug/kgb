import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { RomHashes } from "@/lib/kgb/hash";
import { expand555 } from "@/lib/kgb/screen";

export type Fact = [label: string, value: ReactNode];

/** Label and value lines. Long values wrap instead of being cut off. */
export function Facts({ rows, mono }: { rows: Fact[]; mono?: boolean }) {
  return (
    <dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)] text-[0.9375rem]">
      {rows.map(([label, value]) => (
        <div key={label} className="col-span-2 grid grid-cols-subgrid border-t border-rule py-2">
          <dt className="pr-6 text-soft">{label}</dt>
          <dd className={"min-w-0 break-words " + (mono ? "font-mono text-sm" : "font-medium")}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Name, file and icon at the top of a game. */
export function GameHeading({
  icon,
  title,
  fileName,
  detail,
}: {
  icon?: ReactNode;
  title: string;
  fileName: string;
  detail?: string;
}) {
  return (
    <div className="flex items-center gap-5">
      {icon}
      <div className="min-w-0">
        <h2 className="text-3xl font-bold leading-tight tracking-tight break-words">{title}</h2>
        {detail && <p className="mt-1 text-soft">{detail}</p>}
        <p className="mt-1 text-sm break-all text-soft">{fileName}</p>
      </div>
    </div>
  );
}

export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-t border-rule">
      <summary className="flex min-h-12 list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        <svg
          viewBox="0 0 16 16"
          className="size-4 shrink-0 text-soft transition-transform duration-200 group-open:rotate-180"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <path d="m3.5 6 4.5 4.5L12.5 6" />
        </svg>
      </summary>
      <div className="pb-5">{children}</div>
    </details>
  );
}

export function IconPlate({
  rgba,
  size,
  empty,
  tone = "light",
}: {
  rgba: Uint8ClampedArray | null;
  size: number;
  empty: string;
  tone?: "light" | "dark";
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !rgba) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0);
  }, [rgba, size]);
  if (!rgba) {
    return (
      <div className="flex size-24 shrink-0 items-center justify-center rounded-lg bg-tint text-center text-sm text-soft">
        {empty}
      </div>
    );
  }
  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className={
        "pixelated size-24 shrink-0 rounded-lg " +
        (tone === "dark" ? "checker-dark" : "checker-light")
      }
      aria-label={`${size} by ${size} icon`}
    />
  );
}

export function HashPanel({
  hashes,
  label = "Checksums",
  onCopied,
}: {
  hashes: RomHashes | null;
  label?: string;
  onCopied?: (msg: string) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  function copyDigest(key: string, name: string, value: string) {
    navigator.clipboard
      ?.writeText(value)
      .then(() => {
        setCopiedKey(key);
        onCopied?.(`Copied ${name}`);
        window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
      })
      .catch(() => {});
  }

  const rows: { key: keyof RomHashes; name: string }[] = [
    { key: "crc32", name: "CRC32" },
    { key: "md5", name: "MD5" },
    { key: "sha1", name: "SHA-1" },
    { key: "sha256", name: "SHA-256" },
  ];

  return (
    <Disclosure title={label}>
      <ul>
        {rows.map(({ key, name }) => {
          const value = hashes?.[key] ?? "";
          return (
            <li
              key={key}
              className="grid grid-cols-[5rem_minmax(0,1fr)_2.75rem] items-center gap-2 text-sm"
            >
              <span className="text-soft">{name}</span>
              <code className="font-mono text-[0.8125rem] leading-snug break-all">
                {value || "Working…"}
              </code>
              <button
                type="button"
                disabled={!value}
                onClick={() => copyDigest(key, name, value)}
                aria-label={`Copy ${name}`}
                className="inline-flex size-11 items-center justify-center rounded-lg text-soft hover:bg-tint hover:text-ink disabled:opacity-45"
              >
                {copiedKey === key ? (
                  <Check className="size-4 text-green" aria-hidden="true" />
                ) : (
                  <Copy className="size-4" aria-hidden="true" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}

export function LutStrip({ lut }: { lut: Uint8Array }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(256, 1);
    for (let i = 0; i < 256; i++) {
      image.data[i * 4] = lut[i * 3] ?? 0;
      image.data[i * 4 + 1] = lut[i * 3 + 1] ?? 0;
      image.data[i * 4 + 2] = lut[i * 3 + 2] ?? 0;
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [lut]);
  return (
    <canvas
      ref={ref}
      width={256}
      height={1}
      className="pixelated h-5 w-full rounded"
      aria-label="Screen color table"
    />
  );
}

export function Rgb555Canvas({ pixels, label }: { pixels: Uint8Array; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(256, 192);
    for (let i = 0; i < 256 * 192; i++) {
      const color = pixels[i * 2]! | (pixels[i * 2 + 1]! << 8);
      const [r, g, b] = expand555(color);
      const o = i * 4;
      image.data[o] = r;
      image.data[o + 1] = g;
      image.data[o + 2] = b;
      image.data[o + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [pixels]);
  return (
    <canvas
      ref={ref}
      width={256}
      height={192}
      className="pixelated h-auto w-full rounded-sm"
      aria-label={label}
    />
  );
}

export function HeaderIconFields({
  preview,
  previewSize,
  empty,
  pickedName,
  iconNote,
  tone = "light",
  onPick,
  onClearPick,
}: {
  preview: Uint8ClampedArray | null;
  previewSize: number;
  empty: string;
  pickedName: string | null;
  iconNote: string | null;
  tone?: "light" | "dark";
  onPick: (file: File) => void;
  onClearPick: () => void;
}) {
  return (
    <div className="flex items-center gap-4">
      <IconPlate rgba={preview} size={previewSize} empty={empty} tone={tone} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <label className="btn btn-plain">
          Choose a picture
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onPick(file);
            }}
          />
        </label>
        {pickedName ? (
          <button
            type="button"
            onClick={onClearPick}
            className="link min-h-11 text-left text-sm break-all whitespace-normal"
          >
            Remove {pickedName}
          </button>
        ) : (
          <p className="text-sm text-soft">
            PNG, JPEG, GIF or WebP, reduced to 32×32 and 15 colors.
          </p>
        )}
        {iconNote && <p className="text-sm font-semibold text-red-deep">{iconNote}</p>}
      </div>
    </div>
  );
}
