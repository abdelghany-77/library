import {lazy, Suspense, useCallback, useEffect, useMemo, useState} from 'react';
import {
  BarChart3,
  BookMarked,
  Compass,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import type {Book, BookContent, ReaderSettings, ReadingSession} from './types/book';
import {STARTER_BOOKS} from './data/starterBooks';
import {parseLocalFile} from './services/bookParser';
import {
  deleteBook,
  getAllBooks,
  getAllSessions,
  getBookContent,
  hasSeededStarterBooks,
  loadAppNightMode,
  loadDailyGoalMinutes,
  loadReaderSettings,
  loadShelves,
  markStarterBooksSeeded,
  recordReadingActivity,
  saveAppNightMode,
  saveBook,
  saveDailyGoalMinutes,
  saveReaderSettings,
  saveShelves,
  updateBookProgress,
} from './services/storage';
import {LibraryView} from './components/LibraryView';
import {ExploreView} from './components/ExploreView';
import {ProgressView} from './components/ProgressView';
import {SettingsView} from './components/SettingsView';
import {BookDetailSheet} from './components/BookDetailSheet';
import {PWAInstallButton} from './components/PWAInstallButton';
import {normalizeSearchText} from './utils/fuzzySearch';
import waraqLogo from './assets/images/waraq_app_logo_1798379620879.jpg';

const BookReader = lazy(() =>
  import('./components/BookReader').then((m) => ({default: m.BookReader})),
);

type ActiveTab = 'library' | 'explore' | 'progress' | 'settings';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('library');
  const [books, setBooks] = useState<Book[]>([]);
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [shelves, setShelves] = useState<string[]>(() => loadShelves());
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number>(() => loadDailyGoalMinutes());
  const [appNightMode, setAppNightMode] = useState<boolean>(() => loadAppNightMode());
  const [readerSettings, setReaderSettings] = useState<ReaderSettings>(() => loadReaderSettings());
  const [loadingLibrary, setLoadingLibrary] = useState(true);

  const [detailBook, setDetailBook] = useState<Book | null>(null);
  const [activeReader, setActiveReader] = useState<{
    book: Book;
    content: BookContent;
    initialPageOverride?: number;
  } | null>(null);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);

  // Sync `.dark` class on <html> and Android status-bar theme-color
  useEffect(() => {
    const root = document.documentElement;
    if (appNightMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', appNightMode ? '#141210' : '#F6F0E4');
    }
    saveAppNightMode(appNightMode);
  }, [appNightMode]);

  const loadLibraryData = useCallback(async () => {
    setLoadingLibrary(true);
    try {
      let existing = await getAllBooks();
      if (existing.length === 0 && !hasSeededStarterBooks()) {
        for (const bundle of STARTER_BOOKS) {
          await saveBook(bundle.book, bundle.content);
        }
        markStarterBooksSeeded();
        existing = await getAllBooks();
      }
      const allSessions = await getAllSessions();
      setBooks(existing);
      setSessions(allSessions);
    } finally {
      setLoadingLibrary(false);
    }
  }, []);

  useEffect(() => {
    void loadLibraryData();
  }, [loadLibraryData]);

  const showNotice = useCallback((msg: string) => {
    setGlobalNotice(msg);
    setTimeout(() => setGlobalNotice(null), 3200);
  }, []);

  const handleOpenBook = useCallback(
    async (book: Book, targetPage?: number) => {
      const content = await getBookContent(book.id);
      if (!content) {
        showNotice('تعذر العثور على محتوى هذا الكتاب محلياً.');
        return;
      }
      setDetailBook(null);
      setActiveReader({book, content, initialPageOverride: targetPage});
    },
    [showNotice],
  );

  const handleUpdateBook = useCallback(async (bookId: string, patch: Partial<Book>) => {
    const updated = await updateBookProgress(bookId, patch);
    if (!updated) return;
    setBooks((prev) =>
      prev
        .map((b) => (b.id === bookId ? updated : b))
        .sort((a, b) => (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt)),
    );
    setDetailBook((curr) => (curr?.id === bookId ? updated : curr));
  }, []);

  const handleSaveReaderProgress = useCallback(
    (
      bookId: string,
      patch: Partial<Book>,
      sessionDelta?: {minutes: number; pagesTurned: number},
    ) => {
      void updateBookProgress(bookId, patch).then((updated) => {
        if (!updated) return;
        setBooks((prev) =>
          prev
            .map((b) => (b.id === bookId ? updated : b))
            .sort((a, b) => (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt)),
        );
        setActiveReader((curr) => (curr && curr.book.id === bookId ? {...curr, book: updated} : curr));
      });

      if (sessionDelta && (sessionDelta.minutes > 0 || sessionDelta.pagesTurned > 0)) {
        void recordReadingActivity(bookId, sessionDelta.minutes, sessionDelta.pagesTurned).then(
          (session) => {
            setSessions((prev) => {
              const idx = prev.findIndex((s) => s.date === session.date);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = session;
                return copy;
              }
              return [...prev, session];
            });
          },
        );
      }
    },
    [],
  );

  const handleDeleteBook = useCallback(
    async (bookId: string) => {
      await deleteBook(bookId);
      setBooks((prev) => prev.filter((b) => b.id !== bookId));
      showNotice('تم حذف الكتاب من مكتبتك.');
    },
    [showNotice],
  );

  const handleAddShelf = useCallback((name: string) => {
    setShelves((prev) => {
      if (prev.includes(name)) return prev;
      const next = [...prev, name];
      saveShelves(next);
      return next;
    });
  }, []);

  const handleRemoveShelf = useCallback((name: string) => {
    setShelves((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((s) => s !== name);
      saveShelves(next);
      return next;
    });
  }, []);

  const handleUpdateReaderSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setReaderSettings((prev) => {
      const next = {...prev, ...patch};
      saveReaderSettings(next);
      return next;
    });
  }, []);

  const handleImportLocalFile = useCallback(
    async (file: File, shelf?: string) => {
      const targetShelf = shelf || shelves[0] || 'أدب وروايات';
      const {book, content} = await parseLocalFile(file, targetShelf);
      await saveBook(book, content);
      setBooks((prev) => [book, ...prev]);
      showNotice(`تمت إضافة «${book.title}» إلى مكتبتك.`);
    },
    [shelves, showNotice],
  );

  const handleBookImported = useCallback(
    (book: Book, openAfter?: boolean) => {
      setBooks((prev) => [book, ...prev.filter((b) => b.id !== book.id)]);
      if (openAfter) {
        void handleOpenBook(book);
      }
    },
    [handleOpenBook],
  );

  const existingTitles = useMemo(() => {
    const set = new Set<string>();
    for (const b of books) {
      set.add(b.title.toLowerCase().trim());
      set.add(normalizeSearchText(b.title));
    }
    return set;
  }, [books]);

  const handleOpenExistingByTitle = useCallback(
    (title: string) => {
      const targetNorm = normalizeSearchText(title);
      const match = books.find(
        (b) =>
          b.title.toLowerCase().trim() === title.toLowerCase().trim() ||
          normalizeSearchText(b.title) === targetNorm,
      );
      if (match) void handleOpenBook(match);
    },
    [books, handleOpenBook],
  );

  const navItems: Array<{id: ActiveTab; label: string; icon: typeof BookMarked}> = [
    {id: 'library', label: 'مكتبتي', icon: BookMarked},
    {id: 'explore', label: 'استكشاف', icon: Compass},
    {id: 'progress', label: 'تقدمي', icon: BarChart3},
    {id: 'settings', label: 'الإعدادات', icon: Settings},
  ];

  return (
    <div className="paper-grain min-h-screen bg-[#F6F0E4] dark:bg-[#141210] text-[#241C16] dark:text-[#DFD6C7] transition-colors duration-200">
      {/* Top Bar (Strict 3-Zone Contract on Desktop, Compact 48px App Bar on Mobile) */}
      <header className="sticky top-0 z-30 border-b border-[#DDD1BC] dark:border-[#2A2520] bg-[#F6F0E4] dark:bg-[#141210] pt-safe">
        <div className="mx-auto flex h-12 md:h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Brand Emblem + Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="min-h-[44px] flex items-center gap-2.5 whitespace-nowrap shrink-0 group"
          >
            <img
              src={waraqLogo}
              alt="شعار وَرَق"
              className="h-8 w-8 rounded-lg object-cover border border-[#C98A4B]/45 shadow-sm transition-transform duration-200 group-hover:scale-105"
            />
            <span className="font-arabic-book text-xl md:text-2xl font-bold tracking-tight text-[#241C16] dark:text-[#F4ECE0]">
              وَرَق
            </span>
          </button>

          {/* Zone 2: Clean Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#6C5D4E] dark:text-[#9E9282]">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'border-[#9A5B25] dark:border-[#C98A4B] text-[#241C16] dark:text-[#F4ECE0] font-bold'
                      : 'border-transparent hover:text-[#241C16] dark:hover:text-[#EFE7DA]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Contextual Actions (Install when available + Night / Day Switch) */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="compact" />
            <button
              type="button"
              onClick={() => setAppNightMode((v) => !v)}
              aria-label={appNightMode ? 'التبديل للوضع النهاري' : 'التبديل للوضع الليلي'}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#EDE4D3] hover:bg-[#E2D5BE] dark:bg-[#221E1A] dark:hover:bg-[#2D2722] text-xs font-bold text-[#241C16] dark:text-[#DFD6C7] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              {appNightMode ? (
                <>
                  <Sun className="h-4 w-4 text-[#C98A4B]" />
                  <span>نهاري</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 text-[#9A5B25]" />
                  <span>ليلي</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Global Toast */}
      {globalNotice && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-[#241C16] dark:bg-[#EFE7DA] text-[#F6F0E4] dark:text-[#141210] px-4 py-2.5 text-xs font-semibold shadow-lg whitespace-nowrap">
          {globalNotice}
        </div>
      )}

      {/* Main Content Container (Expanded cleanly on Desktop, Thumb-comfortable on Mobile) */}
      <main className="mx-auto max-w-6xl px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        {loadingLibrary ? (
          <div className="py-24 text-center text-sm text-[#7D6D5B] dark:text-[#9E9282]">
            جارٍ فتح مكتبتك الشخصية...
          </div>
        ) : (
          <>
            <div className={activeTab === 'library' ? 'block' : 'hidden'}>
              <LibraryView
                books={books}
                shelves={shelves}
                nightMode={appNightMode}
                onOpenBook={(book) => void handleOpenBook(book)}
                onSelectBookDetails={setDetailBook}
                onAddShelf={handleAddShelf}
                onGoExplore={() => setActiveTab('explore')}
                onQuickImportFile={(file) => {
                  void handleImportLocalFile(file).catch((err) => {
                    showNotice(
                      err instanceof Error ? err.message : 'تعذر استيراد الملف المختار.',
                    );
                  });
                }}
              />
            </div>

            {activeTab === 'explore' && (
              <ExploreView
                shelves={shelves}
                existingTitles={existingTitles}
                onBookImported={handleBookImported}
                onImportLocalFile={handleImportLocalFile}
                onOpenExistingByTitle={handleOpenExistingByTitle}
              />
            )}

            {activeTab === 'progress' && (
              <ProgressView
                books={books}
                sessions={sessions}
                dailyGoalMinutes={dailyGoalMinutes}
                onChangeDailyGoal={(mins) => {
                  setDailyGoalMinutes(mins);
                  saveDailyGoalMinutes(mins);
                }}
                onOpenBook={(book, page) => void handleOpenBook(book, page)}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                appNightMode={appNightMode}
                onToggleAppNightMode={setAppNightMode}
                readerSettings={readerSettings}
                onUpdateReaderSettings={handleUpdateReaderSettings}
                shelves={shelves}
                onAddShelf={handleAddShelf}
                onRemoveShelf={handleRemoveShelf}
                onBackupRestored={async () => {
                  setShelves(loadShelves());
                  setDailyGoalMinutes(loadDailyGoalMinutes());
                  setReaderSettings(loadReaderSettings());
                  await loadLibraryData();
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb-zone ergonomic, 56px height, >=44px hitboxes) */}
      <nav
        aria-label="التنقل الرئيسي"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#DDD1BC] dark:border-[#2A2520] bg-[#F6F0E4] dark:bg-[#141210] pb-safe"
      >
        <div className="grid grid-cols-4 h-14 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'text-[#9A5B25] dark:text-[#D59656] font-bold'
                    : 'text-[#7D6D5B] dark:text-[#8F8273]'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.4 : 1.8} />
                <span className="text-[10px] leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Book Details, Progress Sync & Bookmarks Sheet */}
      {detailBook && (
        <BookDetailSheet
          book={detailBook}
          shelves={shelves}
          onClose={() => setDetailBook(null)}
          onOpenBook={(book, page) => void handleOpenBook(book, page)}
          onUpdateBook={handleUpdateBook}
          onDeleteBook={handleDeleteBook}
        />
      )}

      {/* Full-Screen Physical 3D Book Reader (Lazy Loaded) */}
      {activeReader && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#F6F0E4] dark:bg-[#141210] text-sm font-medium text-[#6C5D4E] dark:text-[#A99C8B]">
              جارٍ فتح صفحات الكتاب...
            </div>
          }
        >
          <BookReader
            book={activeReader.book}
            content={activeReader.content}
            initialPageOverride={activeReader.initialPageOverride}
            settings={readerSettings}
            onUpdateSettings={handleUpdateReaderSettings}
            onSaveProgress={handleSaveReaderProgress}
            onClose={() => setActiveReader(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
