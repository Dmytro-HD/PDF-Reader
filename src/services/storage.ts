import * as SQLite from "expo-sqlite";
import { Directory, File, FileMode, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import { Asset } from "expo-asset";
import { MIGRATION_2, SCHEMA, SCHEMA_VERSION } from "../domain/schema";
import { isLocalPdfUri } from "../domain/incoming";
import { commitImport } from "../domain/importOperation";
import {
  normalizeReaderOptions,
  type ReaderOptions,
  normalizePosition,
  normalizePreferences,
  type Position,
  type ReaderPreferences,
} from "../domain/reader";

export type DocumentRecord = {
  id: string;
  name: string;
  originalName: string;
  filename: string;
  size: number;
  pages: number;
  page: number;
  ratio: number;
  favorite: number;
  addedAt: number;
  openedAt: number;
  deleted: number;
};
export type Bookmark = {
  id: string;
  documentId: string;
  page: number;
  ratio: number;
  createdAt: number;
};
export type ThemeSetting = "system" | "light" | "dark";
export const libraryDirectory = () =>
  new Directory(Paths.document, "pdf-library");
export const documentFile = (document: Pick<DocumentRecord, "filename">) => {
  if (!/^[a-z0-9-]+\.pdf$/.test(document.filename))
    throw new Error("Некоректне ім’я локального файла.");
  return new File(libraryDirectory(), document.filename);
};
const makeId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;
let writeTail: Promise<unknown> = Promise.resolve();
function write<T>(task: () => Promise<T>): Promise<T> {
  const next = writeTail.then(task);
  writeTail = next.catch(() => undefined);
  return next;
}
async function connect() {
  const db = await SQLite.openDatabaseAsync("pdf-reader.db");
  await db.execAsync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const version = await db.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version;",
  );
  if ((version?.user_version ?? 0) > SCHEMA_VERSION)
    throw new Error("База даних створена новішою версією застосунку.");
  if (!version?.user_version)
    await db.withExclusiveTransactionAsync(async (tx) => {
      await tx.execAsync(SCHEMA);
    });
  else if (version.user_version === 1)
    await db.withExclusiveTransactionAsync(async (tx) => {
      await tx.execAsync(MIGRATION_2);
    });
  libraryDirectory().create({ intermediates: true, idempotent: true });
  coverDirectory().create({ intermediates: true, idempotent: true });
  // Recover interrupted deletions first. The tombstone is durable before touching the file.
  const removed = await db.getAllAsync<DocumentRecord>(
    "SELECT * FROM documents WHERE deleted = 1",
  );
  for (const row of removed) {
    const file = documentFile(row);
    if (file.exists) file.delete();
    await db.runAsync("DELETE FROM documents WHERE id = ?", row.id);
  }
  const rows = await db.getAllAsync<{ filename: string }>(
    "SELECT filename FROM documents",
  );
  const known = new Set(rows.map((row) => row.filename));
  for (const file of libraryDirectory().list()) {
    if (
      file instanceof File &&
      (/\.partial$/.test(file.name) ||
        (/^[a-z0-9-]+\.pdf$/.test(file.name) && !known.has(file.name)))
    )
      file.delete();
  }
  const coverIds = new Set(
    rows.map((row) => row.filename.replace(/\.pdf$/, "")),
  );
  for (const file of coverDirectory().list()) {
    if (
      file instanceof File &&
      (!coverIds.has(file.name.replace(/\.jpg$/, "")) ||
        file.name.endsWith(".partial"))
    )
      file.delete();
  }
  return db;
}
export function database() {
  if (!databasePromise)
    databasePromise = connect().catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  return databasePromise;
}
export async function getDocuments() {
  return (await database()).getAllAsync<DocumentRecord>(
    "SELECT * FROM documents WHERE deleted = 0 ORDER BY openedAt DESC, addedAt DESC",
  );
}
export async function getDocument(id: string) {
  return (await database()).getFirstAsync<DocumentRecord>(
    "SELECT * FROM documents WHERE id = ? AND deleted = 0",
    id,
  );
}
export async function importDocument(): Promise<DocumentRecord | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: "application/pdf",
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const selected = result.assets[0];
  return importPdfFile(selected.uri, selected.name, true);
}
const externalImports = new Map<string, Promise<DocumentRecord>>();
export function importExternalDocument(
  uri: string,
  name: string,
  requestId: string,
) {
  if (!isLocalPdfUri(uri))
    return Promise.reject(
      new Error("Можна відкрити лише локальний PDF із файлового застосунку."),
    );
  const key = requestId || uri;
  let promise = externalImports.get(key);
  if (!promise) {
    promise = importPdfFile(uri, name || "Імпортований PDF", false);
    externalImports.set(key, promise);
    void promise.catch(() => externalImports.delete(key));
    if (externalImports.size > 20)
      externalImports.delete(externalImports.keys().next().value!);
  }
  return promise;
}
async function importPdfFile(
  uri: string,
  name: string,
  cleanupCache: boolean,
): Promise<DocumentRecord> {
  return write(async () => {
    const db = await database();
    const source = new File(uri);
    const maxBytes = (await getFileLimit()) * 1024 * 1024;
    if (!source.exists)
      throw new Error(
        "Немає доступу до файла. Відкрий його через файловий застосунок ще раз.",
      );
    if (source.size > maxBytes)
      throw new Error(
        `Ліміт PDF — ${Math.round(maxBytes / 1024 / 1024)} МБ. Зміни його в налаштуваннях або вибери менший файл.`,
      );
    if (Paths.availableDiskSpace < source.size + 12 * 1024 * 1024)
      throw new Error("Недостатньо вільного місця для імпорту PDF.");
    const id = makeId();
    const safeName = name.trim().slice(0, 180) || "Без назви";
    const row: DocumentRecord = {
      id,
      name: safeName.replace(/\.pdf$/i, "") || "Без назви",
      originalName: safeName,
      filename: `${id}.pdf`,
      size: 0,
      pages: 0,
      page: 1,
      ratio: 0,
      favorite: 0,
      addedAt: Date.now(),
      openedAt: 0,
      deleted: 0,
    };
    const partial = new File(libraryDirectory(), `${id}.partial`);
    const final = documentFile(row);
    let digest = "";
    let existing: DocumentRecord | null = null;
    await commitImport({
      copy: () => source.copy(partial),
      commitFile: async () => {
        row.size = partial.size;
        if (!row.size || (source.size > 0 && row.size !== source.size))
          throw new Error("Копіювання PDF не завершено або файл порожній.");
        if (row.size > maxBytes)
          throw new Error(
            `Ліміт PDF — ${Math.round(maxBytes / 1024 / 1024)} МБ. Зміни його в налаштуваннях або вибери менший файл.`,
          );
        // Some content providers only expose a stream. Validate the private copy,
        // rather than requiring random-access reads on the incoming URI.
        const handle = partial.open(FileMode.ReadOnly);
        try {
          if (
            !String.fromCharCode(...(await handle.readBytes(1024))).includes(
              "%PDF-",
            )
          )
            throw new Error("Цей файл не схожий на PDF.");
        } finally {
          handle.close();
        }
        digest = await partial.digest("SHA-256");
        existing = await db.getFirstAsync<DocumentRecord>(
          "SELECT * FROM documents WHERE digest = ? AND deleted = 0",
          digest,
        );
        if (existing && !documentFile(existing).exists) {
          await partial.move(documentFile(existing));
        } else if (!existing) await partial.move(final);
      },
      insertRecord: async () => {
        if (existing) return;
        await db.runAsync(
          "INSERT INTO documents (id,name,originalName,filename,size,addedAt,digest) VALUES (?,?,?,?,?,?,?)",
          row.id,
          row.name,
          row.originalName,
          row.filename,
          row.size,
          row.addedAt,
          digest,
        );
      },
      rollbackFiles: async () => {
        if (partial.exists) partial.delete();
        if (final.exists) final.delete();
      },
    });
    // Never delete a file supplied by another app. Only our picker cache is disposable.
    try {
      if (existing && partial.exists && partial.uri.endsWith(".partial"))
        partial.delete();
      if (cleanupCache && source.uri.startsWith(Paths.cache.uri))
        source.delete();
    } catch {
      /* The OS may already have removed the cache entry. */
    }
    return existing ?? row;
  });
}
export const renameDocument = (id: string, name: string) =>
  write(async () => {
    const cleaned = name.trim().slice(0, 180);
    if (!cleaned) throw new Error("Введи назву документа.");
    await (
      await database()
    ).runAsync(
      "UPDATE documents SET name = ? WHERE id = ? AND deleted = 0",
      cleaned,
      id,
    );
  });
export const favoriteDocument = (id: string, favorite: boolean) =>
  write(async () => {
    await (
      await database()
    ).runAsync(
      "UPDATE documents SET favorite = ? WHERE id = ? AND deleted = 0",
      favorite ? 1 : 0,
      id,
    );
  });
export const deleteDocument = (row: DocumentRecord) =>
  write(async () => {
    const db = await database();
    await db.runAsync("UPDATE documents SET deleted = 1 WHERE id = ?", row.id);
    const file = documentFile(row);
    if (file.exists) file.delete();
    const cover = coverFile(row.id);
    if (cover.exists) cover.delete();
    await db.runAsync("DELETE FROM documents WHERE id = ?", row.id);
  });
export const openDocument = (id: string) =>
  write(async () => {
    await (
      await database()
    ).runAsync(
      "UPDATE documents SET openedAt = ? WHERE id = ?",
      Date.now(),
      id,
    );
  });
export const saveSession = (
  id: string,
  position: Position,
  prefs: ReaderPreferences,
  pages: number,
) =>
  write(async () => {
    const db = await database();
    const next = normalizePosition(position, pages || undefined);
    await db.withExclusiveTransactionAsync(async (tx) => {
      await tx.runAsync(
        "UPDATE documents SET page = ?, ratio = ?, pages = ? WHERE id = ? AND deleted = 0",
        next.page,
        next.ratio,
        pages,
        id,
      );
      await tx.runAsync(
        "INSERT INTO reading_preferences(documentId,value) VALUES (?,?) ON CONFLICT(documentId) DO UPDATE SET value = excluded.value",
        id,
        JSON.stringify(normalizePreferences(prefs)),
      );
    });
  });
export async function getPreferences(id: string) {
  await writeTail;
  const row = await (
    await database()
  ).getFirstAsync<{ value: string }>(
    "SELECT value FROM reading_preferences WHERE documentId = ?",
    id,
  );
  try {
    return normalizePreferences(row ? JSON.parse(row.value) : null);
  } catch {
    return normalizePreferences(null);
  }
}
export async function getBookmarks(id: string) {
  return (await database()).getAllAsync<Bookmark>(
    "SELECT * FROM bookmarks WHERE documentId = ? ORDER BY page",
    id,
  );
}
export const addBookmark = (id: string, position: Position) =>
  write(async () => {
    const next = normalizePosition(position);
    await (
      await database()
    ).runAsync(
      "INSERT INTO bookmarks(id,documentId,page,ratio,createdAt) VALUES (?,?,?,?,?) ON CONFLICT(documentId,page) DO UPDATE SET ratio = excluded.ratio",
      makeId(),
      id,
      next.page,
      next.ratio,
      Date.now(),
    );
  });
export const removeBookmark = (id: string) =>
  write(async () => {
    await (await database()).runAsync("DELETE FROM bookmarks WHERE id = ?", id);
  });
export async function getTheme(): Promise<ThemeSetting> {
  const row = await (
    await database()
  ).getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'theme'",
  );
  return row?.value === "light" || row?.value === "dark" ? row.value : "system";
}
export const setTheme = (theme: ThemeSetting) =>
  write(async () => {
    await (
      await database()
    ).runAsync(
      "INSERT INTO settings(key,value) VALUES ('theme',?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      theme,
    );
  });

let viewerPromise: Promise<string> | undefined;
export function prepareViewer(): Promise<string> {
  if (!viewerPromise)
    viewerPromise = (async () => {
      await database();
      const asset = Asset.fromModule(
        require("../../assets/pdf-viewer/reader.html"),
      );
      await asset.downloadAsync();
      if (!asset.localUri)
        throw new Error(
          "Ресурси читача ще не завантажені. Відкрий застосунок із підключенням до Expo один раз.",
        );
      const destination = new File(libraryDirectory(), "reader.html");
      if (destination.exists) destination.delete();
      await new File(asset.localUri).copy(destination);
      return destination.uri;
    })().catch((error) => {
      viewerPromise = undefined;
      throw error;
    });
  return viewerPromise;
}

export type ReaderPreset = {
  id: string;
  name: string;
  preferences: ReaderPreferences;
};
export async function getFileLimit(): Promise<75 | 100> {
  const row = await (
    await database()
  ).getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key='fileLimit'",
  );
  return row?.value === "100" ? 100 : 75;
}
export const setFileLimit = (limit: 75 | 100) =>
  write(async () => {
    await (
      await database()
    ).runAsync(
      "INSERT INTO settings(key,value) VALUES ('fileLimit',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      String(limit === 100 ? 100 : 75),
    );
  });
export const savePreferences = (id: string, preferences: ReaderPreferences) =>
  write(async () => {
    await (
      await database()
    ).runAsync(
      "INSERT INTO reading_preferences(documentId,value) VALUES (?,?) ON CONFLICT(documentId) DO UPDATE SET value=excluded.value",
      id,
      JSON.stringify(normalizePreferences(preferences)),
    );
  });
export async function getPresets(): Promise<ReaderPreset[]> {
  const row = await (
    await database()
  ).getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key='readerPresets'",
  );
  try {
    const values = JSON.parse(row?.value ?? "[]");
    return Array.isArray(values)
      ? values
          .filter(
            (value) =>
              value &&
              typeof value.id === "string" &&
              typeof value.name === "string",
          )
          .slice(0, 30)
          .map((value) => ({
            id: value.id,
            name: value.name.slice(0, 60),
            preferences: normalizePreferences(value.preferences),
          }))
      : [];
  } catch {
    return [];
  }
}
export const savePreset = (
  name: string,
  preferences: ReaderPreferences,
  page: number,
) =>
  write(async () => {
    const cleaned = name.trim().slice(0, 60);
    if (!cleaned) throw new Error("Введи назву пресета.");
    const values = await getPresets();
    if (values.length >= 30)
      throw new Error("Можна зберегти до 30 пресетів. Видали непотрібний.");
    const next = normalizePreferences({
      ...preferences,
      crop: preferences.overrides[String(page)] ?? preferences.crop,
      overrides: {},
    });
    values.push({ id: makeId(), name: cleaned, preferences: next });
    await (
      await database()
    ).runAsync(
      "INSERT INTO settings(key,value) VALUES ('readerPresets',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      JSON.stringify(values),
    );
    return values;
  });
export const deletePreset = (id: string) =>
  write(async () => {
    const values = (await getPresets()).filter((value) => value.id !== id);
    await (
      await database()
    ).runAsync(
      "INSERT INTO settings(key,value) VALUES ('readerPresets',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      JSON.stringify(values),
    );
    return values;
  });

export async function getReaderOptions(): Promise<ReaderOptions> {
  await writeTail;
  const row = await (
    await database()
  ).getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key='readerOptions'",
  );
  try {
    return normalizeReaderOptions(JSON.parse(row?.value ?? "{}"));
  } catch {
    return normalizeReaderOptions(null);
  }
}
export const setReaderOptions = (options: ReaderOptions) =>
  write(async () => {
    await (
      await database()
    ).runAsync(
      "INSERT INTO settings(key,value) VALUES ('readerOptions',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      JSON.stringify(normalizeReaderOptions(options)),
    );
  });

export const coverDirectory = () => new Directory(Paths.cache, "pdf-covers-v1");
function coverFile(id: string) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error("Invalid cover ID");
  return new File(coverDirectory(), id + ".jpg");
}
export async function getCoverUris(): Promise<Record<string, string>> {
  await database();
  const result: Record<string, string> = {};
  for (const file of coverDirectory().list()) {
    if (file instanceof File && /^[a-z0-9-]+\.jpg$/.test(file.name))
      result[file.name.slice(0, -4)] = file.uri;
  }
  return result;
}
export function saveCover(id: string, data: string): Promise<string> {
  return write(async () => {
    if (data.length > 90_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data))
      throw new Error("Invalid thumbnail");
    if (!(await getDocument(id))) throw new Error("Document removed");
    coverDirectory().create({ intermediates: true, idempotent: true });
    const partial = new File(coverDirectory(), id + ".partial");
    const target = coverFile(id);
    try {
      partial.write(data, { encoding: "base64" });
      partial.move(target, { overwrite: true });
      return target.uri;
    } finally {
      if (partial.exists) partial.delete();
    }
  });
}
