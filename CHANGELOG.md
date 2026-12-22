# Changelog

All notable changes to KGB are documented here.

## [Unreleased]

### Added
- **3D portal stage:** 3DS files fly through a portal and land as cartridges you can click to download. A second portal turns them into DS cards.
- **One ZIP for a whole batch:** ROMs, DS files, or both. Files that can't be read are skipped and listed.
- **Save import and export:** move in-game saves between the player and other emulators as `.sav`, or import a save GodMode9 dumped from a 3DS.
- **Playable DS files:** GB and GBC games up to 2 MB now get a `.nds` with an emulator inside, based on GameYob, instead of a title card. In-game saves work. GBA games still get a title card. Tested in melonDS only.

### Fixed
- **Lost in-game saves:** many GBA games started with a blank save in the browser player, which then replaced the real one.
- **Blank DS title cards:** both screens stayed white in melonDS. The card now shows on both.

### Changed
- **New interface and logo.** The sample-file buttons are gone from the page; the synthetic builders remain for tests and the CLI.
- DS title cards and default DS icons use the new colors.

## [2.0.0] - 2026-12-06

### Added
- **GB & GBC Virtual Console Extraction:** Added 3DS IVFC Level-3 RomFS parsing + raw signature fallback (`src/lib/kgb/romfs.ts`, `src/lib/kgb/gb.ts`, `public/kgb.py`) and synthetic GB/GBC test CIA builders (`--synth-gb`).
- **In-Browser mGBA Emulator:** Integrated `@wasm-gaming/mgba-wasm` (`0.3.1`, MPL-2.0) synced at install/build time via `scripts/sync-mgba.mjs` into gitignored `public/mgba/`, featuring OPFS save-state slots, battery saves, LCD blending, pixel grid, PNG snapshots, fullscreen, keyboard/gamepad support, and tactile touch controls.
- **Preservation Digests:** Added client-side & CLI `CRC32`, `MD5`, `SHA-1`, and `SHA-256` digests with one-click copy buttons.
- **Web Worker Offloading & Batch Queue:** Moved CIA/NDS/ROM parsing, hashing, and packing off the main thread (`src/lib/kgb/worker.ts`, `worker-client.ts`) and added multi-file batch inspection + bulk ROM download.
- **DS Banner Studio & NitroFS Explorer:** Added light/dark DS menu transparency toggle, UTF-16LE banner title editing, DSi `0x0103` animated banner icon + CRC patching, full searchable NitroFS file listing, and per-file extraction.
- **Python CLI Parity:** Added GB/GBC RomFS extraction, NDS inspection/extraction (`--extract-all`), DS carrier packing (`--pack-nds`), and multi-file batch support to `public/kgb.py`.
- **UI & Packaging:** Self-hosted Nunito Variable and JetBrains Mono Variable fonts (`@fontsource-variable/*`), responsive 2-column desktop workbench, Open Graph / Twitter metadata, `AppNotFoundComponent`, Dependabot, issue/PR templates, `SECURITY.md`, and configurable `NITRO_PRESET`.

### Fixed
- **NDS 4bpp Banner Transparency:** Reserved palette slot `0` (`0x0000`) as transparent per GBATEK DS banner spec, capping opaque median-cut quantization at 15 colors (`1..15`) and decoding slot `0` with alpha `0`.
- **BLZ File Offsets:** Set `romInFile` to `null` when ExeFS `.code` is BLZ-decompressed instead of emitting invalid on-disk offsets.
- **TS ↔ Python Schema Parity:** Aligned `caaJson()` and `public_report()` JSON keys and warning behavior across TypeScript and Python.
- **Blob Download Reliability:** Deferred `URL.revokeObjectURL` and removed unnecessary multi-megabyte buffer copies.
- **Repo Hygiene:** Removed orphaned `assets/image.png`, switched CI to `npm ci` + Prettier format verification, and restored README badges, live demo link, Node requirement, and legal disclaimer.
