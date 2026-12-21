/**
 * Pictures and documents a visitor attached on Quarter's front page before signing up. Like the idea they
 * typed, they stay in the visitor's own browser and are waiting in their dashboard afterwards. Nothing is
 * sent anywhere from the front page.
 */
import { IDEA_DAYS } from "./quarter-idea";

export const FILES_MAX = 5;
export const FILE_MAX_BYTES = 10 * 1024 * 1024;
/** What the file picker offers. Pictures have their own picker. */
export const FILE_ACCEPT = ".pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,image/png,image/jpeg,image/webp,image/heic,image/gif";

const TYPES = /^(image\/(png|jpeg|webp|heic|heif|gif)|application\/pdf|text\/(plain|csv)|application\/(msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)))$/;
const NAMES = /\.(png|jpe?g|webp|heic|heif|gif|pdf|txt|csv|docx?|xlsx?|pptx?)$/i;

export type FileFacts = { name: string; type: string; size: number };

/** Why a file cannot be attached, in the visitor's words, or null when it can. `held` is how many are attached already. */
export function fileRefusal(file: FileFacts, held: number): string | null {
  if (held >= FILES_MAX) return `You can attach up to ${FILES_MAX} files.`;
  if (file.size <= 0) return "That file is empty.";
  if (file.size > FILE_MAX_BYTES) return "That file is too large. Keep each one under 10 MB.";
  // Some phones give a file no type, so its name decides. A type that is given must be one we take.
  const known = file.type ? TYPES.test(file.type.toLowerCase()) : NAMES.test(file.name);
  return known ? null : "That kind of file cannot be attached. Use a picture, a PDF or a document.";
}

const DB = "quarter-front", STORE = "kept", KEY = "files";
type Kept = { at: number; files: unknown[] };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const ask = window.indexedDB.open(DB, 1);
    ask.onupgradeneeded = () => { ask.result.createObjectStore(STORE); };
    ask.onsuccess = () => resolve(ask.result);
    ask.onerror = () => reject(ask.error ?? new Error("storage refused"));
    ask.onblocked = () => reject(new Error("storage busy"));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const asked = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(asked.result);
      tx.onerror = () => reject(tx.error ?? new Error("storage failed"));
      tx.onabort = () => reject(tx.error ?? new Error("storage stopped"));
    });
  } finally { db.close(); }
}

/** Keeps what the visitor attached. Attaching nothing keeps nothing. */
export async function keepFiles(files: File[]): Promise<void> {
  try {
    if (files.length === 0) { await run("readwrite", (s) => s.delete(KEY)); return; }
    await run("readwrite", (s) => s.put({ at: Date.now(), files: files.slice(0, FILES_MAX) } satisfies Kept, KEY));
  } catch { /* private browsing: they attach again in the dashboard */ }
}

/** The files kept in this browser, leaving out anything too old, broken or no longer allowed. */
export async function readFiles(): Promise<File[]> {
  try {
    const kept = await run<Kept | undefined>("readonly", (s) => s.get(KEY) as IDBRequest<Kept | undefined>);
    const now = Date.now();
    if (!kept || typeof kept.at !== "number" || !Array.isArray(kept.files) || now < kept.at || now - kept.at > IDEA_DAYS * 86_400_000) return [];
    const files: File[] = [];
    for (const f of kept.files) if (f instanceof File && fileRefusal(f, files.length) === null) files.push(f);
    return files;
  } catch { return []; }
}

export async function clearFiles(): Promise<void> {
  try { await run("readwrite", (s) => s.delete(KEY)); } catch { /* nothing kept */ }
}
