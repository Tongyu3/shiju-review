/**
 * Persistent Local Audio Cache (IndexedDB)
 * Ensures each sentence + voice combination is generated via Breeze TTS ONLY ONCE
 * and replayed from local storage on subsequent loops/reviews with zero quota cost.
 */

const DB_NAME = 'shiju_audio_cache_db';
const DB_VERSION = 1;
const STORE_NAME = 'audio_blobs';

export interface CachedAudioEntry {
  cacheKey: string;
  blob: Blob;
  voiceCode: string;
  textPreview: string;
  sizeBytes: number;
  createdAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function buildAudioCacheKey(text: string, voiceCode: string, toneTag = 'auto'): string {
  const normalized = text.trim().replace(/\s+/g, ' ');
  // Deterministic lightweight hash + prefix so keys stay compact and collision-free
  let hash = 2166136261;
  const raw = `${voiceCode}::${toneTag}::${normalized}`;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tts_${voiceCode}_${(hash >>> 0).toString(36)}_${normalized.length}`;
}

export async function getCachedAudio(cacheKey: string): Promise<CachedAudioEntry | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => resolve((req.result as CachedAudioEntry) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveCachedAudio(
  cacheKey: string,
  blob: Blob,
  voiceCode: string,
  text: string
): Promise<void> {
  const db = await openDb();
  const entry: CachedAudioEntry = {
    cacheKey,
    blob,
    voiceCode,
    textPreview: text.slice(0, 40),
    sizeBytes: blob.size,
    createdAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(entry);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function deleteCachedAudio(cacheKey: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).delete(cacheKey);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

export async function listCachedKeys(): Promise<string[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => resolve(req.result.map(String));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function listCachedEntries(): Promise<Omit<CachedAudioEntry, 'blob'>[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as CachedAudioEntry[]) || [];
        resolve(
          items
            .map(({ blob: _blob, ...meta }) => meta)
            .sort((a, b) => b.createdAt - a.createdAt)
        );
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getCacheStats(): Promise<{ count: number; totalBytes: number }> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as CachedAudioEntry[]) || [];
        const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
        resolve({ count: items.length, totalBytes });
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}

export async function clearAllAudioCache(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
