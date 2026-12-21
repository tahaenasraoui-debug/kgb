<div align="center">

# KGB

**Get your GBA, GB and GBC games back out of 3DS Virtual Console `.cia` files. Convert a whole batch in your browser, play them, or pack them into DS `.nds` title cards.**

[![CI](https://github.com/tahaenasraoui-debug/kgb/actions/workflows/ci.yml/badge.svg)](https://github.com/tahaenasraoui-debug/kgb/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-000000?logo=vercel)](https://kgb-theta.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live App:** [kgb-theta.vercel.app](https://kgb-theta.vercel.app)

</div>

Files stay in your browser (or local terminal). Nothing is uploaded, and no external fonts or servers are contacted at runtime.

![KGB Walkthrough](docs/assets/demo.gif)

## Features

- **Batch conversion:** Drop as many `.cia`, `.cxi`, `.gba`, `.gb`, `.gbc`, or `.nds` files as you like. They convert one at a time in a Web Worker, a broken file never stops the rest, and you can click each cartridge to download its game or take everything as one ZIP (ROMs, DS files, or both).
- **3D stage:** Cartridges leave a 3DS-style console, pass through a portal and come out as GBA or GB cartridges. A second portal turns them into DS cards. The models are generic, with no logos or game art. Rendering stops when nothing moves, and the page works fully without WebGL or with reduced motion.
- **GBA VC (`AGB_FIRM`) CIA/CXI extraction:** Parses decrypted (`NoCrypto`) injects, strips boot preambles, decompresses BLZ `.code`, decodes the `0x360`-byte `.CAA` footer (save chip, RTC flag, LCD ghosting, sleep combo, and video LUT), trims optional trailing `0xFF` padding, and exports `.gba`, 48x48 SMDH PNG icons, `.caa.json`, and `.caa.bin`.
- **GB & GBC VC RomFS extraction:** Parses 3DS IVFC Level-3 RomFS metadata (with raw signature scan fallback) to extract bank-exact `.gb` and `.gbc` ROMs alongside SMDH icons and headers.
- **Preservation Digests:** Computes `CRC32`, `MD5`, `SHA-1`, and `SHA-256` digests in-browser and in CLI for No-Intro / preservation verification.
- **In-Browser Handheld Player:** Plays extracted or standalone `.gba`, `.gb`, and `.gbc` ROMs locally via `@wasm-gaming/mgba-wasm` (`MPL-2.0`) with 4 OPFS save-state slots, battery saves, LCD blending, pixel grid, PNG screenshots, keyboard/gamepad bindings, and touch controls.
- **DS Title Card Packing & Banner Studio:** Packs GBA/GB/GBC ROMs inside valid `.nds` carrier binaries with editable card metadata and dual-screen previews. The DS shows the card and stores the ROM; it does not run the game. On existing `.nds`/`.srl` ROMs, explores/extracts NitroFS files and patches `32x32` 4bpp icons (correctly reserving index `0` for transparency and updating DSi `0x0103` animated banner slots) plus Home Menu banner titles.
- **Python 3 CLI (`public/kgb.py`):** Zero-dependency stdlib CLI synchronized with the TypeScript parsers for single or batch CIA extraction, NDS inspection/extraction, and DS carrier packing.

## Scope & Legal Notes

- **GBA to CIA injection:** KGB inspects and extracts `.cia` files; it does not build `.cia` injects. Use an established injector such as NSUI or vcoven.
- **Encrypted CIAs:** KGB reads decrypted (`NoCrypto`) containers. Decrypt encrypted dumps with GodMode9 on your console before loading.
- **Use only files you own:** Do not upload, distribute, or share copyrighted ROM, BIOS, or CIA dumps. Use `--synth` / `--synth-gb` to generate synthetic fixtures for bug reports and testing.

## Screenshots

| Desktop (`1440x900`) | Mobile (`390x844`) |
| :---: | :---: |
| ![KGB Desktop](docs/assets/desktop.png) | ![KGB Mobile](docs/assets/mobile.png) |

## Quick Start

Requires **Node.js 22.6+** (for `--experimental-strip-types`) and **Python 3.10+** for the CLI.

```bash
npm ci --no-audit --no-fund
npm run dev
```

Open `http://localhost:8080` in your browser. `postinstall`/`predev`/`prebuild` automatically copy `mgba.js` and `mgba.wasm` from `@wasm-gaming/mgba-wasm` into the gitignored `public/mgba/` directory.

Build and preview locally:

```bash
npm run build
npm run preview
```

`npm run build` outputs for Vercel by default via Nitro (`NITRO_PRESET=vercel`). To target a generic Node server or another Nitro preset, pass `NITRO_PRESET=node-server npm run build`.

## Python CLI (`public/kgb.py`)

```bash
# Extract ROM, .caa.json, .caa.bin, and 48x48 .png icon (single or batch)
python3 public/kgb.py game.cia more.cia -o ./out --trim-ff

# Extract and also pack a .nds title-card carrier
python3 public/kgb.py game.cia -o ./out --pack-nds

# Inspect a .nds file, extract embedded GBA/GB/GBC + icon (or all NitroFS files)
python3 public/kgb.py cart.nds -o ./out --extract-all

# Generate synthetic GBA or GB test .cia files and run built-in self-tests
python3 public/kgb.py --synth sample-gba.cia
python3 public/kgb.py --synth-gb sample-gb.cia
python3 public/kgb.py --self-test
```

## Architecture

- `src/components/kgb-app.tsx` & `src/components/kgb/`: Page layout, game list, CIA/ROM/NDS detail views, DS carrier packer, mGBA emulator shell, and CLI viewer. `games.ts` holds the file and naming logic.
- `src/components/kgb/stage/`: The Three.js portal scene, loaded only when needed.
- `src/lib/kgb/zip.ts`: Store-only ZIP writer for batch downloads.
- `src/lib/kgb/`: Binary parsers, encoders, hashes, and Web Worker bridge (`parse.ts`, `romfs.ts`, `gb.ts`, `gba.ts`, `blz.ts`, `smdh.ts`, `nds.ts`, `screen.ts`, `crc16.ts`, `hash.ts`, `format.ts`, `synthetic.ts`, `worker.ts`, `worker-client.ts`).
- `public/kgb.py`: Standalone Python 3 CLI kept in schema and format lockstep with `src/lib/kgb/`.
- `scripts/sync-mgba.mjs`: Syncs `mgba.js` & `mgba.wasm` from `@wasm-gaming/mgba-wasm` into `public/mgba/`.

## Verification

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
python3 public/kgb.py --self-test
npm run build
```

## Contributing

1. Fork or branch from `main` for focused bug fixes, format parsers, or UI improvements.
2. Run all commands in **Verification** above before opening a pull request. Never commit real ROM or CIA files.

## License & Attribution

- KGB source code: MIT License ([LICENSE](LICENSE)).
- In-browser emulation powered by [@wasm-gaming/mgba-wasm](https://github.com/wasm-gaming/mGBA-wasm) (mGBA compiled to WebAssembly, licensed under MPL-2.0).
