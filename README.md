# KGB

Client-side GBA, 3DS Virtual Console (`.cia`), and Nintendo DS (`.nds`) ROM inspector, extractor, and icon editor built with React, TypeScript, and TanStack Start, paired with a standalone zero-dependency Python 3 CLI (`public/kgb.py`).

![KGB Walkthrough](docs/assets/demo.gif)

## Features

- **In-browser inspection (zero uploads):** Drop a `.cia`, `.cxi`, `.gba`, or `.nds` file, or click **Try sample .cia** to inspect a synthetic Virtual Console inject immediately.
- **CIA to GBA extraction:** Parses Nintendo 3DS AGB_FIRM (`NoCrypto`) injects, strips boot preambles, decodes BLZ-compressed `.code`, inspects the `0x360`-byte `.CAA` footer (save chip, RTC flag, LCD ghosting fix, sleep combo, and video LUT), trims optional trailing `0xFF` padding, and exports `.gba`, 48x48 SMDH PNG icons, `.caa.json`, and `.caa.bin`.
- **GBA to DS title card packing:** Embeds a `.gba` ROM as `rom.gba` inside a `.nds` carrier binary with top/bottom DS screen previews and optional 16-color (`32x32`) banner artwork.
- **DS banner icon patching:** Inspects files inside `.nds`/`.srl` ROMs, extracts embedded `.gba` payloads, and writes custom `32x32` menu icons (`*.icon.nds`).
- **Python 3 CLI (`public/kgb.py`):** Stdlib-only terminal extractor (`python3 public/kgb.py game.cia -o ./out --trim-ff`, `--synth`, `--self-test`).

## Screenshots

| Desktop (`1440x900`) | Mobile (`390x844`) |
| :---: | :---: |
| ![KGB Desktop](docs/assets/desktop.png) | ![KGB Mobile](docs/assets/mobile.png) |

## Quick Start

```bash
npm install --no-audit --no-fund
npm run dev
```

Open `http://localhost:8080` in your browser, or run the standalone CLI directly:

```bash
python3 public/kgb.py --self-test
python3 public/kgb.py game.cia -o ./out --trim-ff
```

## Architecture

- `src/components/kgb-app.tsx` & `src/components/kgb/`: File ingestion, sample `.cia` loader, CIA dossier, GBA header panel, DS carrier preview, NDS icon editor, and Python CLI viewer.
- `src/lib/kgb/`: Binary parsers and encoders (`parse.ts`, `blz.ts`, `gba.ts`, `smdh.ts`, `nds.ts`, `screen.ts`, `crc16.ts`, `format.ts`, `synthetic.ts`).
- `public/kgb.py`: Standalone Python 3 extractor synchronized with the TypeScript parser tests.

## Verification

```bash
npm run lint
npm run typecheck
npm test
python3 public/kgb.py --self-test
npm run build
```

## Contributing

1. Fork or branch from `main` for focused bug fixes, format parsers, or UI polish.
2. Run `npm run lint`, `npm run typecheck`, `npm test`, `python3 public/kgb.py --self-test`, and `npm run build` before opening a pull request.

## License

See [LICENSE](LICENSE).
