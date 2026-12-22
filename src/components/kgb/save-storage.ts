/** The emulator keeps each game's battery save here, inside the browser's private storage. */
const SAVE_FILE = "sram.bin";

async function openFolder(path: string, create: boolean): Promise<FileSystemDirectoryHandle> {
  let dir = await navigator.storage.getDirectory();
  for (const part of path.split("/")) dir = await dir.getDirectoryHandle(part, { create });
  return dir;
}

export async function readBatterySave(path: string): Promise<Uint8Array | null> {
  try {
    const handle = await (await openFolder(path, false)).getFileHandle(SAVE_FILE);
    const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    return bytes.length > 0 ? bytes : null;
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotFoundError") return null;
    throw err;
  }
}

export async function writeBatterySave(path: string, data: Uint8Array): Promise<void> {
  const handle = await (await openFolder(path, true)).getFileHandle(SAVE_FILE, { create: true });
  const writable = await handle.createWritable();
  await writable.write(new Uint8Array(data));
  await writable.close();
}
