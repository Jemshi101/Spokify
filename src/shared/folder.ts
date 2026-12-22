// The folder the user picked (Settings → Storage) for downloaded voices and saved audio, so they can
// live on another drive instead of in the browser's profile on the system drive. The folder is kept as
// a FileSystemDirectoryHandle in the extension's IndexedDB, which every extension page, the audio host
// and its worker can open. Inside it Spokify keeps two folders: "voices" and "saved audio".
//
// The browser asks the user to allow access to the folder. That permission can lapse (after a restart,
// unless the user chose "Allow on every visit"); then nothing is downloaded to the system drive behind
// their back: loading a voice fails with FolderAccessError, and the popup and settings page offer
// "Allow access".

type Permission = 'granted' | 'denied' | 'prompt';
type WithPermission = FileSystemDirectoryHandle & {
  queryPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
};

export const VOICES_DIR = 'voices';
export const AUDIO_DIR = 'saved audio';
/** The browser caches voices were downloaded into before a folder was chosen. */
export const MODEL_CACHES = ['transformers-cache', 'spokify-piper', 'spokify-supertonic'];

const DB = 'spokify-folder';
const STORE = 'handles';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = d.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
    });
  } finally {
    d.close();
  }
}

/** The chosen folder, or null when Spokify uses the browser's storage. */
export const getFolder = () => idb<FileSystemDirectoryHandle | undefined>('readonly', (s) => s.get('root')).then((h) => h ?? null);

export const setFolder = (h: FileSystemDirectoryHandle | null) =>
  idb<unknown>('readwrite', (s) => (h ? s.put(h, 'root') : s.delete('root')) as IDBRequest<unknown>).then(() => undefined);

export class FolderAccessError extends Error {
  constructor(name: string) {
    super(`Spokify isn't allowed to use your storage folder "${name}" right now. Open the Spokify popup and click Allow access`);
    this.name = 'FolderAccessError';
  }
}

/** Whether Spokify may read and write the folder now. Workers can't query, so they try instead. */
export async function permission(h: FileSystemDirectoryHandle): Promise<Permission> {
  const p = h as WithPermission;
  if (p.queryPermission) {
    try {
      return await p.queryPermission({ mode: 'readwrite' });
    } catch {}
  }
  try {
    await h.getDirectoryHandle(VOICES_DIR, { create: true });
    return 'granted';
  } catch {
    return 'prompt';
  }
}

/** Asks the user to allow access (needs a click). True when allowed. */
export async function requestAccess(h: FileSystemDirectoryHandle): Promise<boolean> {
  const p = h as WithPermission;
  if ((await permission(h)) === 'granted') return true;
  return (await p.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted';
}

export type FolderStatus = { kind: 'browser' } | { kind: 'folder'; name: string; allowed: boolean };

export async function folderStatus(): Promise<FolderStatus> {
  const h = await getFolder().catch(() => null);
  return h ? { kind: 'folder', name: h.name, allowed: (await permission(h)) === 'granted' } : { kind: 'browser' };
}

/** The folder to store into, or null for the browser's storage. Throws when a folder is set but not allowed. */
export async function activeFolder(): Promise<FileSystemDirectoryHandle | null> {
  const h = await getFolder().catch(() => null);
  if (!h) return null;
  if ((await permission(h)) !== 'granted') throw new FolderAccessError(h.name);
  return h;
}

export async function readFile(dir: FileSystemDirectoryHandle, name: string): Promise<File | null> {
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch (e) {
    if ((e as DOMException).name === 'NotFoundError' || (e as DOMException).name === 'TypeMismatchError') return null;
    throw e;
  }
}

export async function writeFile(dir: FileSystemDirectoryHandle, name: string, data: Blob): Promise<void> {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await w.write(data);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => {});
    throw e;
  }
}

/** A name not used yet in the folder: "Title.mp4", else "Title (2).mp4". */
export async function freeName(dir: FileSystemDirectoryHandle, name: string): Promise<string> {
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let i = 1; ; i++) {
    const n = i === 1 ? name : `${base} (${i})${ext}`;
    if (!(await readFile(dir, n))) return n;
  }
}

/** Short, stable id for a URL (FNV-1a). */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** "model.onnx" from a URL, with characters file systems reject replaced. */
const baseName = (url: string) => (new URL(url, 'https://x/').pathname.split('/').pop() || 'file').replace(/[\\/:*?"<>|]+/g, '_').slice(-80);

const INDEX = 'index.json';
/** One writer at a time for each folder's index (Supertonic loads several files at once). */
const locks = new Map<string, Promise<unknown>>();
function locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(key) ?? Promise.resolve()).then(fn, fn);
  locks.set(key, run.catch(() => {}));
  return run;
}

/**
 * A Cache Storage stand-in for downloaded voice files: in the chosen folder when there is one (under
 * "voices/<cache name>", with an index.json of which file holds which URL), else the browser cache of
 * that name. A file found in the browser cache while a folder is chosen is moved into the folder.
 */
export class ModelCache {
  constructor(readonly name: string) {}

  private async dir(): Promise<FileSystemDirectoryHandle | null> {
    const root = await activeFolder();
    return root && (await (await root.getDirectoryHandle(VOICES_DIR, { create: true })).getDirectoryHandle(this.name, { create: true }));
  }

  private async index(dir: FileSystemDirectoryHandle): Promise<Record<string, string>> {
    const f = await readFile(dir, INDEX);
    try {
      return f ? JSON.parse(await f.text()) : {};
    } catch {
      return {};
    }
  }

  async match(key: string | Request): Promise<Response | undefined> {
    const url = typeof key === 'string' ? key : key.url;
    const dir = await this.dir();
    if (!dir) return (await caches.open(this.name)).match(url);
    const name = (await this.index(dir))[url];
    const file = name ? await readFile(dir, name) : null;
    if (file) return new Response(file);
    // Downloaded before the folder was chosen: move it over.
    const browser = await caches.open(this.name);
    const old = await browser.match(url);
    if (!old) return undefined;
    await this.store(dir, url, await old.blob());
    await browser.delete(url);
    return this.match(url);
  }

  async put(key: string | Request, response: Response): Promise<void> {
    const url = typeof key === 'string' ? key : key.url;
    const dir = await this.dir();
    if (!dir) return (await caches.open(this.name)).put(url, response);
    await this.store(dir, url, await response.blob());
  }

  async delete(key: string | Request | { url: string }): Promise<boolean> {
    const url = typeof key === 'string' ? key : key.url;
    const dir = await this.dir();
    if (!dir) return (await caches.open(this.name)).delete(url);
    return locked(this.name, async () => {
      const idx = await this.index(dir);
      const name = idx[url];
      if (!name) return false;
      await dir.removeEntry(name).catch(() => {});
      delete idx[url];
      await writeFile(dir, INDEX, new Blob([JSON.stringify(idx, null, 1)]));
      return true;
    });
  }

  /** The URLs stored, as Cache.keys() gives them. */
  async keys(): Promise<readonly { url: string }[]> {
    const dir = await this.dir();
    if (!dir) return (await caches.open(this.name)).keys();
    return Object.keys(await this.index(dir)).map((url) => ({ url }));
  }

  private store(dir: FileSystemDirectoryHandle, url: string, blob: Blob): Promise<void> {
    return locked(this.name, async () => {
      const idx = await this.index(dir);
      const used = new Set(Object.entries(idx).filter(([u]) => u !== url).map(([, n]) => n));
      let name = idx[url] ?? baseName(url);
      if (used.has(name) || name === INDEX) name = `${hash(url)}-${name}`;
      await writeFile(dir, name, blob);
      idx[url] = name;
      await writeFile(dir, INDEX, new Blob([JSON.stringify(idx, null, 1)]));
    });
  }
}

/** Moves every voice downloaded into the browser's storage into the folder. */
export async function moveModelsToFolder(onFile?: (done: number, total: number) => void): Promise<number> {
  const jobs: { cache: Cache; into: ModelCache; req: Request }[] = [];
  for (const name of MODEL_CACHES) {
    if (!(await caches.has(name))) continue;
    const cache = await caches.open(name);
    for (const req of await cache.keys()) jobs.push({ cache, into: new ModelCache(name), req });
  }
  let done = 0;
  for (const { cache, into, req } of jobs) {
    onFile?.(done, jobs.length);
    const res = await cache.match(req);
    if (res) await into.put(req.url, res);
    await cache.delete(req);
    done++;
  }
  onFile?.(done, jobs.length);
  return jobs.length;
}

/** Copies a folder's contents into another (recursively), then removes them from the first. */
export async function moveTree(from: FileSystemDirectoryHandle, to: FileSystemDirectoryHandle): Promise<void> {
  for await (const [name, entry] of (from as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (entry.kind === 'directory') {
      await moveTree(entry as FileSystemDirectoryHandle, await to.getDirectoryHandle(name, { create: true }));
    } else {
      await writeFile(to, name, await (entry as FileSystemFileHandle).getFile());
    }
    await from.removeEntry(name, { recursive: true });
  }
}

/** Bytes in a folder, counted recursively. */
export async function treeSize(dir: FileSystemDirectoryHandle): Promise<number> {
  let n = 0;
  for await (const [, entry] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    n += entry.kind === 'directory' ? await treeSize(entry as FileSystemDirectoryHandle) : (await (entry as FileSystemFileHandle).getFile()).size;
  }
  return n;
}
