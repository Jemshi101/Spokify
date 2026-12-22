// Saved audio files, listed in the extension's IndexedDB (shared by the audio host, the save dialog and
// the settings page, which all run on the extension's origin). The audio itself is in IndexedDB too, or,
// when the user chose a storage folder (Settings → Storage), a file in its "saved audio" folder. Files
// stay until the user deletes them or removes Spokify.
import { AUDIO_DIR, activeFolder, freeName, readFile, writeFile } from './folder';

export interface SavedAudio {
  id: string;
  title: string;
  /** The page it was saved from. */
  pageUrl: string;
  ext: string;
  bytes: number;
  seconds: number;
  /** Date.now() when it was saved. */
  created: number;
  /** "Supertonic · Female 4". */
  voice: string;
  blob: Blob;
  /** Its file name in the storage folder's "saved audio" folder, when it's kept there. */
  file?: string;
}

export type SavedAudioInfo = Omit<SavedAudio, 'blob'>;
type Stored = SavedAudioInfo & { blob?: Blob };

const DB = 'spokify-audio';
const STORE = 'files';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
    });
  } finally {
    db.close();
  }
}

const put = (rec: Stored) => run('readwrite', (s) => s.put(rec)).then(() => undefined);
const get = (id: string) => run<Stored | undefined>('readonly', (s) => s.get(id));

async function audioDir(root: FileSystemDirectoryHandle) {
  return root.getDirectoryHandle(AUDIO_DIR, { create: true });
}

/** Into the storage folder when one is chosen and allowed, else into IndexedDB. */
export async function saveAudio(file: SavedAudio): Promise<void> {
  const root = await activeFolder().catch(() => null);
  if (!root) return put(file);
  const dir = await audioDir(root);
  const name = await freeName(dir, fileName(file.title, file.ext));
  await writeFile(dir, name, file.blob);
  const { blob: _blob, ...info } = file;
  await put({ ...info, file: name });
}

export async function getAudio(id: string): Promise<SavedAudio | undefined> {
  const rec = await get(id);
  if (!rec || rec.blob) return rec as SavedAudio | undefined;
  const root = await activeFolder();
  const blob = root && rec.file ? await readFile(await audioDir(root), rec.file) : null;
  if (!blob) throw new Error(`"${rec.file}" isn't in your storage folder any more`);
  return { ...rec, blob };
}

export async function deleteAudio(id: string): Promise<void> {
  const rec = await get(id);
  if (rec?.file) {
    const root = await activeFolder().catch(() => null);
    if (root) await (await audioDir(root)).removeEntry(rec.file).catch(() => {});
  }
  await run('readwrite', (s) => s.delete(id));
}

/** Moves saved audio kept in IndexedDB into the folder (true) or back out of it (false). Returns how many moved. */
export async function moveSavedAudio(toFolder: boolean, root: FileSystemDirectoryHandle): Promise<number> {
  const all = await run<Stored[]>('readonly', (s) => s.getAll());
  const dir = await audioDir(root);
  let n = 0;
  for (const rec of all) {
    if (toFolder && rec.blob) {
      const name = await freeName(dir, fileName(rec.title, rec.ext));
      await writeFile(dir, name, rec.blob);
      const { blob: _blob, ...info } = rec;
      await put({ ...info, file: name });
      n++;
    } else if (!toFolder && rec.file) {
      const blob = await readFile(dir, rec.file);
      if (!blob) continue;
      const { file: name, ...info } = rec;
      await put({ ...info, blob: new Blob([blob], { type: blob.type }) });
      await dir.removeEntry(name!).catch(() => {});
      n++;
    }
  }
  return n;
}

/** Newest first, without the audio itself. */
export async function listAudio(): Promise<SavedAudioInfo[]> {
  const all = await run<SavedAudio[]>('readonly', (s) => s.getAll());
  return all.map(({ blob: _blob, ...info }) => info).sort((a, b) => b.created - a.created);
}

/** "12:05" or "1:02:05". */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  const hms = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return (hms[0] ? `${hms[0]}:${String(hms[1]).padStart(2, '0')}` : `${hms[1]}`) + `:${String(hms[2]).padStart(2, '0')}`;
}

/** A file name from the page title: no characters file systems reject, not too long. */
export function fileName(title: string, ext: string): string {
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim();
  return `${base || 'Spokify audio'}.${ext}`;
}

export const sizeLabel = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

/** Starts a download of a saved file (from a click: browsers block downloads without one in frames). */
export function downloadAudio(file: SavedAudio) {
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName(file.title, file.ext);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
