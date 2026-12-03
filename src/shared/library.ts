// Saved audio files, kept in the extension's IndexedDB (shared by the audio host, the save dialog and
// the settings page, which all run on the extension's origin). Files stay until the user deletes them
// or removes Spokify.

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
}

export type SavedAudioInfo = Omit<SavedAudio, 'blob'>;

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

export const saveAudio = (file: SavedAudio) => run('readwrite', (s) => s.put(file)).then(() => undefined);
export const getAudio = (id: string) => run<SavedAudio | undefined>('readonly', (s) => s.get(id));
export const deleteAudio = (id: string) => run('readwrite', (s) => s.delete(id)).then(() => undefined);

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
