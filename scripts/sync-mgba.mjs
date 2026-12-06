import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const srcDir = path.join(root, "node_modules", "@wasm-gaming", "mgba-wasm", "dist", "mgba");
const destDir = path.join(root, "public", "mgba");
const files = ["mgba.js", "mgba.wasm"];

if (!existsSync(srcDir)) {
  console.warn("[sync-mgba] @wasm-gaming/mgba-wasm not installed yet; skipping copy.");
  process.exit(0);
}

mkdirSync(destDir, { recursive: true });

for (const name of files) {
  const src = path.join(srcDir, name);
  const dest = path.join(destDir, name);
  if (!existsSync(src)) {
    throw new Error(`[sync-mgba] Missing runtime asset: ${src}`);
  }
  const srcStat = statSync(src);
  if (existsSync(dest)) {
    const destStat = statSync(dest);
    if (destStat.size === srcStat.size && destStat.mtimeMs >= srcStat.mtimeMs) {
      continue;
    }
  }
  copyFileSync(src, dest);
}
