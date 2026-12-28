import type {
  Book,
  BookContent,
  LibraryBackupPayload,
  ReaderSettings,
  ReadingSession,
} from '../types/book';

const DB_NAME = 'WaraqPersonalLibraryDB';
const DB_VERSION = 1;
const STORE_BOOKS = 'books';
const STORE_CONTENTS = 'contents';
const STORE_SESSIONS = 'sessions';

const LS_SETTINGS = 'waraq_reader_settings_v1';
const LS_SHELVES = 'waraq_custom_shelves_v1';
const LS_GOAL_MINUTES = 'waraq_daily_goal_minutes_v1';
const LS_APP_NIGHT = 'waraq_app_night_mode_v1';
const LS_SEEDED = 'waraq_starter_seeded_v1';
const LS_LAST_PAGE_MIRROR = 'waraq_last_page_mirror_v1';

interface LastPageMirrorEntry {
  currentPage: number;
  totalPages: number;
  currentChapterIndex: number;
  currentChapterTitle?: string;
  charOffset: number;
  progressPercent: number;
  readingSeconds: number;
  lastReadAt: number;
}

function readLastPageMirror(): Record<string, LastPageMirrorEntry> {
  try {
    const raw = localStorage.getItem(LS_LAST_PAGE_MIRROR);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveLastPageSyncMirror(bookId: string, entry: LastPageMirrorEntry): void {
  try {
    const map = readLastPageMirror();
    map[bookId] = entry;
    localStorage.setItem(LS_LAST_PAGE_MIRROR, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: 'cream',
  fontFamily: 'amiri',
  fontSize: 19,
  lineHeight: 1.9,
  margin: 'normal',
  warmth: 12,
  brightness: 100,
  flipMode: 'realistic',
  soundEnabled: false,
  twoPageOnDesktop: true,
};

export const DEFAULT_SHELVES = ['أدب وروايات', 'فكر وفلسفة', 'كلاسيكيات عالمية', 'تطوير الذات'];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_CONTENTS)) {
        db.createObjectStore(STORE_CONTENTS, {keyPath: 'bookId'});
      }
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, {keyPath: 'date'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllBooks(): Promise<Book[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_BOOKS, 'readonly');
  const books = await reqToPromise<Book[]>(tx.objectStore(STORE_BOOKS).getAll());
  const mirror = readLastPageMirror();

  // Reconcile any newer synchronous last-page checkpoint saved during abrupt app exit
  const reconciled: Book[] = [];
  for (const book of books) {
    const m = mirror[book.id];
    if (m && m.lastReadAt > (book.lastReadAt || 0)) {
      const merged: Book = {
        ...book,
        currentPage: m.currentPage,
        totalPages: m.totalPages,
        currentChapterIndex: m.currentChapterIndex,
        currentChapterTitle: m.currentChapterTitle ?? book.currentChapterTitle,
        charOffset: m.charOffset,
        progressPercent: m.progressPercent,
        readingSeconds: Math.max(book.readingSeconds || 0, m.readingSeconds || 0),
        lastReadAt: m.lastReadAt,
        status: m.progressPercent >= 100 ? 'finished' : 'reading',
      };
      reconciled.push(merged);
      void updateBookProgress(book.id, merged);
    } else {
      reconciled.push(book);
    }
  }

  return reconciled.sort((a, b) => (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt));
}

export async function saveBook(book: Book, content?: BookContent): Promise<void> {
  const db = await openDB();
  const stores = content ? [STORE_BOOKS, STORE_CONTENTS] : [STORE_BOOKS];
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore(STORE_BOOKS).put(book);
  if (content) {
    tx.objectStore(STORE_CONTENTS).put(content);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateBookProgress(
  bookId: string,
  patch: Partial<
    Pick<
      Book,
      | 'currentPage'
      | 'totalPages'
      | 'currentChapterIndex'
      | 'currentChapterTitle'
      | 'charOffset'
      | 'progressPercent'
      | 'readingSeconds'
      | 'lastReadAt'
      | 'status'
      | 'completedAt'
      | 'bookmarks'
      | 'highlights'
      | 'shelf'
      | 'shelfOrder'
      | 'coverAccent'
    >
  >,
): Promise<Book | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_BOOKS, 'readwrite');
  const store = tx.objectStore(STORE_BOOKS);
  const existing = await reqToPromise<Book | undefined>(store.get(bookId));
  if (!existing) return null;

  const updated: Book = {...existing, ...patch};
  store.put(updated);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return updated;
}

export async function getBookContent(bookId: string): Promise<BookContent | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_CONTENTS, 'readonly');
  const result = await reqToPromise<BookContent | undefined>(
    tx.objectStore(STORE_CONTENTS).get(bookId),
  );
  return result || null;
}

export async function deleteBook(bookId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_BOOKS, STORE_CONTENTS], 'readwrite');
  tx.objectStore(STORE_BOOKS).delete(bookId);
  tx.objectStore(STORE_CONTENTS).delete(bookId);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function getAllSessions(): Promise<ReadingSession[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_SESSIONS, 'readonly');
  const sessions = await reqToPromise<ReadingSession[]>(tx.objectStore(STORE_SESSIONS).getAll());
  return sessions.sort((a, b) => a.date.localeCompare(b.date));
}

export async function recordReadingActivity(
  bookId: string,
  addedMinutes: number,
  addedPages: number,
): Promise<ReadingSession> {
  const date = getTodayKey();
  const db = await openDB();
  const tx = db.transaction(STORE_SESSIONS, 'readwrite');
  const store = tx.objectStore(STORE_SESSIONS);
  const existing = await reqToPromise<ReadingSession | undefined>(store.get(date));

  const booksSet = new Set(existing?.booksTouched || []);
  booksSet.add(bookId);

  const updated: ReadingSession = {
    date,
    minutes: Number(((existing?.minutes || 0) + addedMinutes).toFixed(2)),
    pagesTurned: (existing?.pagesTurned || 0) + addedPages,
    booksTouched: Array.from(booksSet),
  };
  store.put(updated);

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return updated;
}

export function loadReaderSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    if (!raw) return DEFAULT_READER_SETTINGS;
    return {...DEFAULT_READER_SETTINGS, ...JSON.parse(raw)};
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export function saveReaderSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadShelves(): string[] {
  try {
    const raw = localStorage.getItem(LS_SHELVES);
    if (!raw) return DEFAULT_SHELVES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SHELVES;
  } catch {
    return DEFAULT_SHELVES;
  }
}

export function saveShelves(shelves: string[]): void {
  try {
    localStorage.setItem(LS_SHELVES, JSON.stringify(shelves));
  } catch {
    // ignore
  }
}

export function loadDailyGoalMinutes(): number {
  try {
    const val = Number(localStorage.getItem(LS_GOAL_MINUTES));
    return Number.isFinite(val) && val >= 5 ? val : 25;
  } catch {
    return 25;
  }
}

export function saveDailyGoalMinutes(minutes: number): void {
  try {
    localStorage.setItem(LS_GOAL_MINUTES, String(minutes));
  } catch {
    // ignore
  }
}

export function loadAppNightMode(): boolean {
  try {
    return localStorage.getItem(LS_APP_NIGHT) === 'true';
  } catch {
    return false;
  }
}

export function saveAppNightMode(isNight: boolean): void {
  try {
    localStorage.setItem(LS_APP_NIGHT, String(isNight));
  } catch {
    // ignore
  }
}

export function hasSeededStarterBooks(): boolean {
  try {
    return localStorage.getItem(LS_SEEDED) === 'true';
  } catch {
    return false;
  }
}

export function markStarterBooksSeeded(): void {
  try {
    localStorage.setItem(LS_SEEDED, 'true');
  } catch {
    // ignore
  }
}

export async function exportProgressBackup(): Promise<LibraryBackupPayload> {
  const [booksMeta, sessions] = await Promise.all([getAllBooks(), getAllSessions()]);
  return {
    version: 1,
    exportedAt: Date.now(),
    booksMeta,
    sessions,
    shelves: loadShelves(),
    dailyGoalMinutes: loadDailyGoalMinutes(),
    readerSettings: loadReaderSettings(),
  };
}

export async function importProgressBackup(payload: LibraryBackupPayload): Promise<number> {
  if (!payload || payload.version !== 1 || !Array.isArray(payload.booksMeta)) {
    throw new Error('ملف النسخة الاحتياطية غير صالح.');
  }
  const db = await openDB();
  const existingBooks = await getAllBooks();
  const existingIds = new Set(existingBooks.map((b) => b.id));

  const tx = db.transaction([STORE_BOOKS, STORE_SESSIONS], 'readwrite');
  const bookStore = tx.objectStore(STORE_BOOKS);
  const sessionStore = tx.objectStore(STORE_SESSIONS);

  let updatedCount = 0;
  for (const meta of payload.booksMeta) {
    if (existingIds.has(meta.id)) {
      bookStore.put(meta);
      updatedCount++;
    }
  }
  if (Array.isArray(payload.sessions)) {
    for (const s of payload.sessions) {
      if (s.date) sessionStore.put(s);
    }
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  if (Array.isArray(payload.shelves) && payload.shelves.length > 0) {
    saveShelves(payload.shelves);
  }
  if (typeof payload.dailyGoalMinutes === 'number') {
    saveDailyGoalMinutes(payload.dailyGoalMinutes);
  }
  if (payload.readerSettings) {
    saveReaderSettings(payload.readerSettings);
  }
  return updatedCount;
}
