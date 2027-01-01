import type { AppState, ImportedDocument } from '../types';

const DOC_DB_NAME = 'shiju_documents_db';
const DOC_DB_VERSION = 1;
const DOC_STORE_NAME = 'documents_store';
const DOC_RECORD_KEY = 'all_documents';

function openDocDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 不可用'));
      return;
    }
    const req = indexedDB.open(DOC_DB_NAME, DOC_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOC_STORE_NAME)) {
        db.createObjectStore(DOC_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadDocumentsFromIdb(): Promise<ImportedDocument[] | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDocDb();
    return await new Promise((resolve, reject) => {
      const tx = db!.transaction(DOC_STORE_NAME, 'readonly');
      const req = tx.objectStore(DOC_STORE_NAME).get(DOC_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result;
        resolve(Array.isArray(val) ? (val as ImportedDocument[]) : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function saveDocumentsToIdb(docs: ImportedDocument[]): Promise<boolean> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDocDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(DOC_STORE_NAME, 'readwrite');
      const req = tx.objectStore(DOC_STORE_NAME).put(docs, DOC_RECORD_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

export interface ShijuBackupPayload {
  schema: 'shiju_backup_v1';
  exportedAt: number;
  includesApiKeys: boolean;
  state: AppState;
}

export function buildBackupPayload(state: AppState, includeApiKeys: boolean): ShijuBackupPayload {
  const safeState: AppState = includeApiKeys
    ? state
    : {
        ...state,
        tts: { ...state.tts, apiKey: '' },
        aiExtract: { ...state.aiExtract, apiKey: '' },
      };
  return {
    schema: 'shiju_backup_v1',
    exportedAt: Date.now(),
    includesApiKeys: includeApiKeys,
    state: safeState,
  };
}

export function parseBackupJson(rawText: string): { state: Partial<AppState>; exportedAt?: number } {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (parsed && parsed.schema === 'shiju_backup_v1' && parsed.state && typeof parsed.state === 'object') {
    return {
      state: parsed.state as Partial<AppState>,
      exportedAt: typeof parsed.exportedAt === 'number' ? parsed.exportedAt : undefined,
    };
  }
  // Also tolerate raw AppState JSON
  if (parsed && Array.isArray(parsed.subjects) && Array.isArray(parsed.cards)) {
    return { state: parsed as Partial<AppState> };
  }
  throw new Error('备份文件格式不正确，请选择「拾句」导出的 .json 备份文件');
}
