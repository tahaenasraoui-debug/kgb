import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { RomHashes } from "@/lib/kgb/hash";
import { expand555 } from "@/lib/kgb/screen";

export function TabButton({
  active,
  disabled,
  id,
  controls,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  id?: string;
  controls?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={active}
      aria-controls={controls}
      disabled={disabled}
      onClick={onClick}
      className={"btn " + (active ? "menu-on" : "menu-off")}
    >
      {children}
    </button>
  );
}

export function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-line-lite px-3 py-3">
      <p className="text-xs font-bold text-muted">{label}</p>
      <p className="mt-1 break-words text-sm font-extrabold leading-snug">{value}</p>
      <p className="mt-1 break-words text-xs font-semibold text-line-deep">{detail}</p>
    </div>
  );
}

export function Action({
  children,
  onClick,
  icon,
  primary,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  icon: ReactNode;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={"btn w-full " + (primary ? "btn-primary" : "btn-ghost")}
    >
      {icon}
      {children}
    </button>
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
      <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl border-4 border-line bg-line-lite text-xs font-extrabold text-muted">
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
        "pixelated h-28 w-28 shrink-0 rounded-xl border-4 border-line " +
        (tone === "dark" ? "checker-dark" : "checker-light")
      }
      aria-label={`${size} by ${size} icon`}
    />
  );
}

export function HashPanel({
  hashes,
  label = "Preservation digests",
  onCopied,
}: {
  hashes: RomHashes | null;
  label?: string;
  onCopied?: (msg: string) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  function copyDigest(key: string, value: string) {
    navigator.clipboard
      ?.writeText(value)
      .then(() => {
        setCopiedKey(key);
        onCopied?.(`Copied ${key.toUpperCase()}`);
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
    <div className="mt-4 min-w-0 overflow-hidden rounded-xl bg-line-lite p-3">
      <p className="text-xs font-extrabold text-line-deep">{label}</p>
      <div className="mt-2 flex min-w-0 flex-col gap-1.5">
        {rows.map(({ key, name }) => {
          const val = hashes?.[key] ?? "";
          const done = copiedKey === key;
          return (
            <div
              key={key}
              className="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-field px-2.5 py-1.5"
            >
              <span className="text-xs font-extrabold text-muted">{name}</span>
              <code className="block min-w-0 truncate font-mono text-xs font-semibold tabular-nums text-ink">
                {val || "Computing..."}
              </code>
              <button
                type="button"
                disabled={!val}
                onClick={() => copyDigest(key, val)}
                aria-label={`Copy ${name} digest`}
                className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-md border border-line/40 bg-line-lite px-2 text-xs font-extrabold text-line-deep disabled:opacity-45"
              >
                {done ? (
                  <Check className="size-3.5 text-green" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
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
      className="pixelated mt-3 h-6 w-full rounded-md border-2 border-line"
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
      className="pixelated h-auto w-full rounded-md bg-ink"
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
  showFile,
  tone = "light",
  onPick,
  onClearPick,
}: {
  preview: Uint8ClampedArray | null;
  previewSize: number;
  empty: string;
  pickedName: string | null;
  iconNote: string | null;
  showFile: boolean;
  tone?: "light" | "dark";
  onPick: (file: File) => void;
  onClearPick: () => void;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-4">
      <IconPlate rgba={preview} size={previewSize} empty={empty} tone={tone} />
      {showFile && (
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <label className="btn btn-ghost cursor-pointer">
            Choose picture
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
              className="min-h-11 text-sm font-extrabold text-line-deep underline-offset-2 hover:underline"
            >
              Remove {pickedName}
            </button>
          ) : (
            <p className="text-xs font-semibold text-muted">
              PNG, JPEG, GIF, or WebP. Transparency preserved on slot 0.
            </p>
          )}
          {iconNote && <p className="text-sm font-bold text-red">{iconNote}</p>}
        </div>
      )}
    </div>
  );
}
