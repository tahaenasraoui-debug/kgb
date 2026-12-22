<div align="center">

# KGB

**Get your GBA, GB and GBC games back out of 3DS Virtual Console `.cia` files. Convert a whole batch in your browser, play them, or pack them into DS `.nds` title cards.**

[![CI](https://github.com/tahaenasraoui-debug/kgb/actions/workflows/ci.yml/badge.svg)](https://github.com/tahaenasraoui-debug/kgb/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-000000?logo=vercel)](https://kgb-theta.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live App:** [kgb-theta.vercel.app](https://kgb-theta.vercel.app)

</div>

Conversion happens in your browser or terminal. Your files are never uploaded.

![Files flying through a portal and becoming GBA cartridges, then DS cards](docs/assets/demo.gif)

The recording and screenshots use generated test files with made-up names, not real games.

## What it does

| You add | You get |
| --- | --- |
| `.cia` or `.cxi` | The `.gba`, `.gb` or `.gbc` game inside, plus its icon and save type |
| `.gba`, `.gb` or `.gbc` | A `.nds` file that shows a title card and stores the ROM |
| `.nds` | Any GBA, GB or GBC game stored inside, the other files, and a way to change the menu icon and title |

- **Convert many at once.** Drop in a batch and click any cartridge to download that game, or save them all as one ZIP of ROMs, DS files, or both. Files that can't be read are listed and skipped.
- **Play in the browser.** Games run on mGBA with four save slots, screenshots, and keyboard, controller or touch controls. Saves stay in that browser, and you can export them or import a `.sav` or a save dumped from a 3DS.
- **Check your ROMs.** Every ROM gets CRC32, MD5, SHA-1 and SHA-256 checksums to compare with a database. You can also cut the empty padding off GBA games extracted from 3DS files.
- **Edit DS title cards.** Change the title, codes and icon before you download.
- **Use the terminal.** `public/kgb.py` does the extraction and DS packing without a browser. It's one Python file with no dependencies.

The 3D scene uses generic models with no logos or game art. If 3D isn't available, the scene is hidden and downloads still work.

## Limits

- **DS files don't run the game.** A DS shows the title card. The ROM is only stored inside, and you can extract it again.
- **3DS files must be decrypted.** Use GodMode9 on your console first.
- **KGB doesn't make `.cia` files.** It only extracts from them. To build one, use an injector such as NSUI.
- **Only use games you own.** Don't share ROM, BIOS or CIA files. For bug reports, make a test file with `--synth` or `--synth-gb`.

## Screenshots

| Desktop | Phone |
| :---: | :---: |
| ![KGB on a desktop with eleven converted games](docs/assets/desktop.png) | ![KGB on a phone with seven converted games](docs/assets/mobile.png) |

## Run it locally

You need Node.js 22.6 or newer. The terminal tool needs Python 3.10 or newer.

```bash
npm ci --legacy-peer-deps
npm run dev
```

Then open `http://localhost:8080`.

`npm run build` makes a Vercel build. For a plain Node server, run `NITRO_PRESET=node-server npm run build`.

## Use it from a terminal

```bash
# Extract games, icons and save details, and cut the padding
python3 public/kgb.py game.cia more.cia -o ./out --trim-ff

# Also make a DS file
python3 public/kgb.py game.cia -o ./out --pack-nds

# Take everything out of a DS file
python3 public/kgb.py cart.nds -o ./out --extract-all

# Make test files, or check that the script works
python3 public/kgb.py --synth sample-gba.cia
python3 public/kgb.py --synth-gb sample-gb.cia
python3 public/kgb.py --self-test
```

## Code layout

- `src/components/kgb-app.tsx`: the page.
- `src/components/kgb/`: the game list, detail views and player. `games.ts` handles files and names.
- `src/components/kgb/stage/`: the Three.js scene, loaded separately from the rest of the page.
- `src/lib/kgb/`: file parsers, DS packing, checksums and ZIP writing. Parsing and packing run in a Web Worker.
- `public/kgb.py`: the terminal version. Keep its output in step with `src/lib/kgb/`.
- `scripts/sync-mgba.mjs`: copies the mGBA files into `public/mgba/` on install and build.

## Checks

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
python3 public/kgb.py --self-test
npm run build
```

## Contributing

Branch from `main` and run the checks above before you open a pull request. Never commit real ROM or CIA files.

## License

KGB is released under the [MIT License](LICENSE). The player uses [@wasm-gaming/mgba-wasm](https://github.com/wasm-gaming/mGBA-wasm), a WebAssembly build of mGBA under MPL-2.0.
