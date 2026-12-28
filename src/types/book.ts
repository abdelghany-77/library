export type BookStatus = 'reading' | 'want' | 'finished';
export type BookSource = 'starter' | 'online' | 'epub' | 'pdf' | 'txt';
export type BookLanguage = 'ar' | 'en';
export type ReaderTheme = 'cream' | 'sepia' | 'night' | 'oled';
export type ReaderFontFamily = 'amiri' | 'cairo' | 'lora';

export interface BookChapter {
  id: string;
  title: string;
  paragraphs: string[];
}

export interface Bookmark {
  id: string;
  pageIndex: number;
  chapterTitle: string;
  excerpt: string;
  createdAt: number;
}

export interface BookHighlight {
  id: string;
  pageIndex: number;
  chapterTitle: string;
  text: string;
  note?: string;
  createdAt: number;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  language: BookLanguage;
  direction: 'rtl' | 'ltr';
  coverUrl?: string;
  coverAccent: string;
  category: string;
  shelf: string;
  shelfOrder?: number;
  status: BookStatus;
  source: BookSource;
  description?: string;
  addedAt: number;
  lastReadAt: number | null;
  // Reading Progress & Exact Resume Tracking
  currentPage: number; // 0-based page index
  totalPages: number;
  currentChapterIndex: number;
  currentChapterTitle?: string;
  charOffset: number; // Exact character offset across full book so reflow preserves exact spot
  progressPercent: number; // 0 - 100
  readingSeconds: number;
  completedAt?: number | null;
  bookmarks: Bookmark[];
  highlights: BookHighlight[];
}

export interface BookContent {
  bookId: string;
  kind: 'chapters' | 'pdf';
  chapters?: BookChapter[];
  pdfData?: ArrayBuffer;
  pdfPageCount?: number;
}

export interface ReadingSession {
  date: string; // YYYY-MM-DD local date
  minutes: number;
  pagesTurned: number;
  booksTouched: string[];
}

export interface ReaderSettings {
  theme: ReaderTheme;
  fontFamily: ReaderFontFamily;
  fontSize: number; // px, 15..28
  lineHeight: number; // 1.5..2.2
  margin: 'compact' | 'normal' | 'wide';
  warmth: number; // 0..60 (amber blue-light filter %)
  brightness: number; // 55..100 (%)
  flipMode: 'realistic' | 'fade';
  soundEnabled: boolean;
  twoPageOnDesktop: boolean;
}

export interface OnlineBookResult {
  id: string;
  source: 'gutendex' | 'archive' | 'openlibrary' | 'wikisource';
  title: string;
  author: string;
  language: 'ar' | 'en' | 'other';
  coverUrl?: string;
  description?: string;
  subjects: string[];
  downloadUrl?: string;
  downloadFormat?: 'epub' | 'pdf' | 'txt' | 'html';
  archiveId?: string;
  year?: string;
  isVerifiedDigital?: boolean;
}

export interface OnlineSearchResponse {
  results: OnlineBookResult[];
  correctedQuery?: string;
  relaxedEpubFilter?: boolean;
  notice?: string;
}

export interface LibraryBackupPayload {
  version: 1;
  exportedAt: number;
  booksMeta: Book[];
  sessions: ReadingSession[];
  shelves: string[];
  dailyGoalMinutes: number;
  readerSettings: ReaderSettings;
}
