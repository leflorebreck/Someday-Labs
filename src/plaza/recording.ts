// A recording the visitor owns, kept in IndexedDB on this device —
// never uploaded, never in the repo. The room plays their copy.
const dbName = 'someday.culture.audio';
const store = 'recordings';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 2);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(store)) d.createObjectStore(store);
      if (!d.objectStoreNames.contains('scores')) d.createObjectStore('scores');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveRecording(pieceId: string, file: File) {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).put({ name: file.name, blob: file }, pieceId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  d.close();
}

export async function readRecording(pieceId: string): Promise<{ name: string; url: string } | null> {
  try {
    const d = await db();
    const row = await new Promise<{ name: string; blob: Blob } | undefined>((resolve, reject) => {
      const req = d.transaction(store).objectStore(store).get(pieceId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    d.close();
    return row ? { name: row.name, url: URL.createObjectURL(row.blob) } : null;
  } catch { return null; }
}

export async function dropRecording(pieceId: string) {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).delete(pieceId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  d.close();
}

// Decoded scores (from dropped .mid/.musicxml files) — same deal:
// the visitor's file decoded on-device, never uploaded.
export async function saveScore(id: string, data: unknown) {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction('scores', 'readwrite');
    tx.objectStore('scores').put(data, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  d.close();
}

export async function readScore<T>(id: string): Promise<T | null> {
  try {
    const d = await db();
    const row = await new Promise<T | undefined>((resolve, reject) => {
      const req = d.transaction('scores').objectStore('scores').get(id);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
    d.close();
    return row ?? null;
  } catch { return null; }
}
