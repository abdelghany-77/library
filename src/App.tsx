import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject} from 'react';
import {Capacitor} from '@capacitor/core';
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  useSearchParams,
} from 'react-router-dom';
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
import {NotFoundView} from './components/NotFoundView';
import {PWAInstallButton} from './components/PWAInstallButton';
import {normalizeSearchText} from './utils/fuzzySearch';
import {runRegisteredBackHandlers} from './utils/backNavigation';
import waraqLogo from './assets/images/waraq_app_logo_1798379620879.jpg';

function safeDecodeParam(raw?: string): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

const BookReader = lazy(() =>
  import('./components/BookReader').then((m) => ({default: m.BookReader})),
);

interface NavRouteItem {
  path: string;
  label: string;
  icon: typeof BookMarked;
}

const NAV_ITEMS: NavRouteItem[] = [
  {path: '/', label: 'مكتبتي', icon: BookMarked},
  {path: '/explore', label: 'استكشاف', icon: Compass},
  {path: '/progress', label: 'تقدمي', icon: BarChart3},
  {path: '/settings', label: 'الإعدادات', icon: Settings},
];

interface ReaderRouteProps {
  books: Book[];
  loadingLibrary: boolean;
  preloadedContentRef: RefObject<{bookId: string; content: BookContent} | null>;
  readerSettings: ReaderSettings;
  onUpdateReaderSettings: (patch: Partial<ReaderSettings>) => void;
  onSaveReaderProgress: (
    bookId: string,
    patch: Partial<Book>,
    sessionDelta?: {minutes: number; pagesTurned: number},
  ) => void;
  onMissingBook: (msg: string) => void;
}

function BookReaderRoute({
  books,
  loadingLibrary,
  preloadedContentRef,
  readerSettings,
  onUpdateReaderSettings,
  onSaveReaderProgress,
  onMissingBook,
}: ReaderRouteProps) {
  const {bookId: rawBookId} = useParams<{bookId: string}>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();

  const decodedId = safeDecodeParam(rawBookId);
  const book = useMemo(() => books.find((b) => b.id === decodedId) || null, [books, decodedId]);

  const targetPageParam = searchParams.get('page');
  const initialPageOverride = useMemo(() => {
    if (!targetPageParam) return undefined;
    const parsed = parseInt(targetPageParam, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }, [targetPageParam]);

  const [content, setContent] = useState<BookContent | null>(() =>
    preloadedContentRef.current?.bookId === decodedId ? preloadedContentRef.current.content : null,
  );
  const [loadingContent, setLoadingContent] = useState<boolean>(() =>
    preloadedContentRef.current?.bookId !== decodedId,
  );

  useEffect(() => {
    if (book) {
      document.title = `${book.title} — وَرَق`;
    }
  }, [book]);

  useEffect(() => {
    if (loadingLibrary) return;
    if (!book) {
      onMissingBook('لم يتم العثور على هذا الكتاب في مكتبتك.');
      navigate('/', {replace: true});
      return;
    }

    if (preloadedContentRef.current?.bookId === book.id) {
      setContent(preloadedContentRef.current.content);
      setLoadingContent(false);
      return;
    }

    let active = true;
    setLoadingContent(true);
    void getBookContent(book.id).then((loaded) => {
      if (!active) return;
      if (!loaded) {
        onMissingBook('تعذر العثور على محتوى هذا الكتاب محلياً.');
        navigate('/', {replace: true});
        return;
      }
      preloadedContentRef.current = {bookId: book.id, content: loaded};
      setContent(loaded);
      setLoadingContent(false);
    });

    return () => {
      active = false;
    };
  }, [book, loadingLibrary, navigate, onMissingBook, preloadedContentRef]);

  const handleCloseReader = useCallback(() => {
    const state = location.state as {fromApp?: boolean} | null;
    if (state?.fromApp && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/', {replace: true});
    }
  }, [location.state, navigate]);

  if (loadingLibrary || loadingContent || !book || !content) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--surface-canvas)] text-sm font-medium text-[var(--ink-muted)]">
        جارٍ فتح صفحات الكتاب...
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--surface-canvas)] text-sm font-medium text-[var(--ink-muted)]">
          جارٍ فتح صفحات الكتاب...
        </div>
      }
    >
      <BookReader
        book={book}
        content={content}
        initialPageOverride={initialPageOverride}
        settings={readerSettings}
        onUpdateSettings={onUpdateReaderSettings}
        onSaveProgress={onSaveReaderProgress}
        onClose={handleCloseReader}
      />
    </Suspense>
  );
}

interface BookDetailRouteProps {
  books: Book[];
  shelves: string[];
  loadingLibrary: boolean;
  onOpenBook: (book: Book, page?: number) => void;
  onUpdateBook: (bookId: string, patch: Partial<Book>) => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
  onMissingBook: (msg: string) => void;
}

function BookDetailRouteOverlay({
  books,
  shelves,
  loadingLibrary,
  onOpenBook,
  onUpdateBook,
  onDeleteBook,
  onMissingBook,
}: BookDetailRouteProps) {
  const {bookId: rawBookId} = useParams<{bookId: string}>();
  const navigate = useNavigate();
  const location = useLocation();
  const decodedId = safeDecodeParam(rawBookId);
  const detailBook = useMemo(() => books.find((b) => b.id === decodedId) || null, [books, decodedId]);

  useEffect(() => {
    if (detailBook) {
      document.title = `وَرَق — ${detailBook.title}`;
    }
  }, [detailBook]);

  useEffect(() => {
    if (!loadingLibrary && !detailBook) {
      onMissingBook('لم يتم العثور على هذا الكتاب في مكتبتك.');
      navigate('/', {replace: true});
    }
  }, [detailBook, loadingLibrary, navigate, onMissingBook]);

  const handleClose = useCallback(() => {
    const state = location.state as {fromApp?: boolean} | null;
    if (state?.fromApp && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/', {replace: true});
    }
  }, [location.state, navigate]);

  if (!detailBook) return null;

  return (
    <BookDetailSheet
      book={detailBook}
      shelves={shelves}
      onClose={handleClose}
      onOpenBook={onOpenBook}
      onUpdateBook={onUpdateBook}
      onDeleteBook={async (id) => {
        await onDeleteBook(id);
        navigate('/', {replace: true});
      }}
    />
  );
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();

  const [books, setBooks] = useState<Book[]>([]);
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [shelves, setShelves] = useState<string[]>(() => loadShelves());
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number>(() => loadDailyGoalMinutes());
  const [appNightMode, setAppNightMode] = useState<boolean>(() => loadAppNightMode());
  const [readerSettings, setReaderSettings] = useState<ReaderSettings>(() => loadReaderSettings());
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);

  const preloadedContentRef = useRef<{bookId: string; content: BookContent} | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const navDepthRef = useRef<number>(0);
  const lastBackPressRef = useRef<number>(0);
  const pwaRearmTimerRef = useRef<number | null>(null);
  const pwaGuardArmedRef = useRef<boolean>(false);
  const locationRef = useRef(location);
  locationRef.current = location;

  const isReaderRoute = location.pathname.startsWith('/read/');
  const isLibraryActive =
    location.pathname === '/' || location.pathname.startsWith('/book/');

  // Track real in-app navigation stack depth so Back never escapes Waraq while inside sub-pages
  useEffect(() => {
    if (navigationType === 'PUSH') {
      navDepthRef.current += 1;
    } else if (navigationType === 'POP') {
      navDepthRef.current = Math.max(0, navDepthRef.current - 1);
    }
  }, [location.key, navigationType]);

  // Update document title & scroll position smoothly on route changes
  useEffect(() => {
    if (location.pathname === '/') {
      document.title = 'وَرَق — مكتبتي';
    } else if (location.pathname === '/explore') {
      document.title = 'وَرَق — استكشاف الكتب';
    } else if (location.pathname === '/progress') {
      document.title = 'وَرَق — تقدمي وإحصائيات القراءة';
    } else if (location.pathname === '/settings') {
      document.title = 'وَرَق — الإعدادات';
    } else if (!location.pathname.startsWith('/read/') && !location.pathname.startsWith('/book/')) {
      document.title = 'صفحة غير موجودة — وَرَق';
    }

    // Reset scroll on top-level view switches (skip when opening/closing the /book/:id detail sheet)
    if (!location.pathname.startsWith('/book/')) {
      window.scrollTo({top: 0, behavior: 'instant'});
    }
  }, [location.pathname]);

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
      metaTheme.setAttribute('content', appNightMode ? '#13110E' : '#F7F2E8');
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
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setGlobalNotice(null), 2600);
  }, []);

  // Android native hardware/gesture Back handler (invoked by MainActivity.java OnBackPressedCallback)
  useEffect(() => {
    window.__waraqHandleHardwareBack = () => {
      // 1. Close any open reader panel/drawer/modal first
      if (runRegisteredBackHandlers()) {
        return 'handled';
      }

      // 2. Navigate back inside the app whenever not on the home library screen
      if (locationRef.current.pathname !== '/') {
        if (navDepthRef.current > 0) {
          navigate(-1);
        } else {
          navigate('/', {replace: true});
        }
        return 'handled';
      }

      // 3. Home screen: require double Back within 2.2s before minimizing app
      const now = Date.now();
      if (now - lastBackPressRef.current < 2200) {
        return 'exit';
      }
      lastBackPressRef.current = now;
      showNotice('اضغط زر الرجوع مرة أخرى للخروج من التطبيق');
      return 'handled';
    };

    return () => {
      delete window.__waraqHandleHardwareBack;
    };
  }, [navigate, showNotice]);

  // Installed Android/iOS Standalone PWA double-back-to-exit guard on Home route (/)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const isStandalonePwa =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & {standalone?: boolean}).standalone === true;
    if (!isStandalonePwa) return;

    const historyIdx =
      typeof window.history.state?.idx === 'number' ? window.history.state.idx : 0;
    const routeState = location.state as {__waraqExitGuard?: boolean} | null;

    // Initial launch on '/': arm a single guard entry so accidental Back swipe doesn't close PWA
    if (location.pathname === '/' && historyIdx === 0 && !routeState?.__waraqExitGuard) {
      if (!pwaGuardArmedRef.current) {
        pwaGuardArmedRef.current = true;
        navigate('/', {state: {__waraqExitGuard: true}});
        return;
      }

      // User pressed Back from the guarded '/' entry -> show confirmation & allow 2nd press within 2.2s to exit
      if (navigationType === 'POP') {
        const now = Date.now();
        if (now - lastBackPressRef.current >= 2200) {
          lastBackPressRef.current = now;
          showNotice('اضغط زر الرجوع مرة أخرى للخروج من التطبيق');
          if (pwaRearmTimerRef.current) window.clearTimeout(pwaRearmTimerRef.current);
          pwaRearmTimerRef.current = window.setTimeout(() => {
            const curIdx =
              typeof window.history.state?.idx === 'number' ? window.history.state.idx : 0;
            if (locationRef.current.pathname === '/' && curIdx === 0) {
              navigate('/', {state: {__waraqExitGuard: true}});
            }
          }, 2300);
        }
      }
    }
  }, [location.pathname, location.state, navigate, navigationType, showNotice]);

  const handleOpenBook = useCallback(
    async (book: Book, targetPage?: number) => {
      const content = await getBookContent(book.id);
      if (!content) {
        showNotice('تعذر العثور على محتوى هذا الكتاب محلياً.');
        return;
      }
      preloadedContentRef.current = {bookId: book.id, content};
      const pageQuery = targetPage && targetPage > 0 ? `?page=${targetPage}` : '';
      navigate(`/read/${encodeURIComponent(book.id)}${pageQuery}`, {
        state: {fromApp: true},
      });
    },
    [navigate, showNotice],
  );

  const handleSelectBookDetails = useCallback(
    (book: Book) => {
      navigate(`/book/${encodeURIComponent(book.id)}`, {
        state: {fromApp: true},
      });
    },
    [navigate],
  );

  const handleUpdateBook = useCallback(async (bookId: string, patch: Partial<Book>) => {
    const updated = await updateBookProgress(bookId, patch);
    if (!updated) return;
    setBooks((prev) =>
      prev
        .map((b) => (b.id === bookId ? updated : b))
        .sort((a, b) => (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt)),
    );
  }, []);

  const handleMoveBookInShelf = useCallback(
    async (bookId: string, direction: 'left' | 'right') => {
      const target = books.find((b) => b.id === bookId);
      if (!target) return;

      // Build current 3D shelf order exactly matching libraryBuilders.ts sorting
      const shelfBooks = books
        .filter((b) => b.shelf === target.shelf)
        .sort((a, b) => {
          const hasA = typeof a.shelfOrder === 'number';
          const hasB = typeof b.shelfOrder === 'number';
          if (hasA && hasB && a.shelfOrder !== b.shelfOrder) {
            return (a.shelfOrder as number) - (b.shelfOrder as number);
          }
          if (hasA !== hasB) return hasA ? -1 : 1;
          const scoreA = a.status === 'reading' ? 2 : a.lastReadAt ? 1 : 0;
          const scoreB = b.status === 'reading' ? 2 : b.lastReadAt ? 1 : 0;
          if (scoreB !== scoreA) return scoreB - scoreA;
          return (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt);
        });

      const currentIdx = shelfBooks.findIndex((b) => b.id === bookId);
      if (currentIdx === -1) return;
      // In 3D shelf X-axis: smaller index is further left (-X), larger index is further right (+X)
      const swapIdx = direction === 'right' ? currentIdx + 1 : currentIdx - 1;
      if (swapIdx < 0 || swapIdx >= shelfBooks.length) return;

      const reordered = [...shelfBooks];
      const [moved] = reordered.splice(currentIdx, 1);
      reordered.splice(swapIdx, 0, moved);

      // Persist clean sequential shelfOrder indices for all books on this shelf
      const orderMap = new Map<string, number>();
      reordered.forEach((b, idx) => orderMap.set(b.id, idx));

      setBooks((prev) =>
        prev.map((b) => (orderMap.has(b.id) ? {...b, shelfOrder: orderMap.get(b.id)} : b)),
      );
      await Promise.all(
        reordered.map((b, idx) => updateBookProgress(b.id, {shelfOrder: idx})),
      );
    },
    [books],
  );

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
      if (preloadedContentRef.current?.bookId === bookId) {
        preloadedContentRef.current = null;
      }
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

  const libraryElement = (
    <LibraryView
      books={books}
      shelves={shelves}
      nightMode={appNightMode}
      onOpenBook={(book) => void handleOpenBook(book)}
      onSelectBookDetails={handleSelectBookDetails}
      onUpdateBook={handleUpdateBook}
      onMoveBookInShelf={handleMoveBookInShelf}
      onAddShelf={handleAddShelf}
      onGoExplore={() => navigate('/explore')}
      onQuickImportFile={(file) => {
        void handleImportLocalFile(file).catch((err) => {
          showNotice(err instanceof Error ? err.message : 'تعذر استيراد الملف المختار.');
        });
      }}
    />
  );

  return (
    <div className="paper-grain min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)] transition-colors duration-200">
      {/* Skip-to-Content Keyboard Accessibility Link */}
      {!isReaderRoute && (
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-50 focus:rounded-xl focus:bg-[var(--accent-primary)] focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-[var(--accent-on)]"
        >
          تخطّي إلى المحتوى الرئيسي
        </a>
      )}

      {/* Top Bar — Strict 3-Zone Contract on Desktop, Compact Frosted App Bar on Mobile */}
      {!isReaderRoute && (
        <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--surface-glass)] backdrop-blur-md pt-safe">
          <div className="mx-auto flex h-13 md:h-15 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
            {/* Zone 1: Brand Emblem + Wordmark */}
            <Link
              to="/"
              className="min-h-[44px] flex items-center gap-2.5 whitespace-nowrap shrink-0 group rounded-xl px-1 -mr-1"
            >
              <img
                src={waraqLogo}
                alt="شعار وَرَق"
                className="h-8 w-8 rounded-lg object-cover ring-1 ring-[var(--accent-primary)]/35 shadow-xs transition-transform duration-200 group-hover:scale-105"
              />
              <span className="font-arabic-book text-xl md:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
                وَرَق
              </span>
            </Link>

            {/* Zone 2: Clean Desktop Navigation Links */}
            <nav
              aria-label="التنقل الرئيسي"
              className="hidden md:flex items-center gap-8 text-sm font-medium text-[var(--ink-muted)]"
            >
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({isActive}) => {
                    const active = item.path === '/' ? isLibraryActive : isActive;
                    return `relative min-h-[44px] px-1 inline-flex items-center transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'text-[var(--ink-primary)] font-bold'
                        : 'hover:text-[var(--ink-primary)]'
                    }`;
                  }}
                >
                  {({isActive}) => {
                    const active = item.path === '/' ? isLibraryActive : isActive;
                    return (
                      <>
                        <span>{item.label}</span>
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] rounded-full transition-opacity duration-200 ${
                            active ? 'bg-[var(--accent-primary)] opacity-100' : 'opacity-0'
                          }`}
                        />
                      </>
                    );
                  }}
                </NavLink>
              ))}
            </nav>

            {/* Zone 3: Contextual Actions (Install when available + Night / Day Switch) */}
            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton variant="compact" />
              <button
                type="button"
                onClick={() => setAppNightMode((v) => !v)}
                aria-label={appNightMode ? 'التبديل للوضع النهاري' : 'التبديل للوضع الليلي'}
                aria-pressed={appNightMode}
                className="min-h-[40px] min-w-[40px] px-3.5 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] border border-[var(--border-hairline)] text-xs font-bold text-[var(--ink-primary)] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {appNightMode ? (
                  <>
                    <Sun className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>نهاري</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>ليلي</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Accessible Global Toast */}
      {globalNotice && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[var(--ink-primary)] text-[var(--surface-canvas)] px-4 py-2.5 text-xs font-semibold shadow-lg whitespace-nowrap"
        >
          {globalNotice}
        </div>
      )}

      {/* Main Routed Content */}
      {isReaderRoute ? (
        <Routes>
          <Route
            path="/read/:bookId"
            element={
              <BookReaderRoute
                books={books}
                loadingLibrary={loadingLibrary}
                preloadedContentRef={preloadedContentRef}
                readerSettings={readerSettings}
                onUpdateReaderSettings={handleUpdateReaderSettings}
                onSaveReaderProgress={handleSaveReaderProgress}
                onMissingBook={showNotice}
              />
            }
          />
        </Routes>
      ) : (
        <main id="main-content" className="mx-auto max-w-6xl px-4 sm:px-6 pt-6 sm:pt-8 pb-24 md:pb-14">
          {loadingLibrary ? (
            <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="جارٍ تحميل المكتبة">
              <div className="h-48 rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border-hairline)]" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {Array.from({length: 4}).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[3/4] rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-hairline)]"
                  />
                ))}
              </div>
            </div>
          ) : (
            <Routes>
              <Route path="/" element={libraryElement} />
              <Route path="/library" element={<Navigate to="/" replace />} />
              <Route
                path="/book/:bookId"
                element={
                  <>
                    {libraryElement}
                    <BookDetailRouteOverlay
                      books={books}
                      shelves={shelves}
                      loadingLibrary={loadingLibrary}
                      onOpenBook={(book, page) => void handleOpenBook(book, page)}
                      onUpdateBook={handleUpdateBook}
                      onDeleteBook={handleDeleteBook}
                      onMissingBook={showNotice}
                    />
                  </>
                }
              />
              <Route
                path="/explore"
                element={
                  <ExploreView
                    shelves={shelves}
                    existingTitles={existingTitles}
                    onBookImported={handleBookImported}
                    onImportLocalFile={handleImportLocalFile}
                    onOpenExistingByTitle={handleOpenExistingByTitle}
                  />
                }
              />
              <Route
                path="/progress"
                element={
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
                }
              />
              <Route
                path="/settings"
                element={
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
                }
              />
              <Route path="*" element={<NotFoundView />} />
            </Routes>
          )}
        </main>
      )}

      {/* Mobile Fixed Bottom Tab Bar (Thumb-zone ergonomic, 58px height, >=44px hitboxes, frosted surface) */}
      {!isReaderRoute && (
        <nav
          aria-label="التنقل السفلي"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--surface-glass)] backdrop-blur-md pb-safe"
        >
          <div className="grid grid-cols-4 h-[58px] items-stretch">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({isActive}) => {
                    const active = item.path === '/' ? isLibraryActive : isActive;
                    return `relative min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${
                      active
                        ? 'text-[var(--accent-primary)] font-bold'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`;
                  }}
                >
                  {({isActive}) => {
                    const active = item.path === '/' ? isLibraryActive : isActive;
                    return (
                      <>
                        <span
                          aria-hidden="true"
                          className={`absolute top-0 h-[2px] w-8 rounded-full transition-opacity duration-200 ${
                            active ? 'bg-[var(--accent-primary)] opacity-100' : 'opacity-0'
                          }`}
                        />
                        <Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.3 : 1.75} />
                        <span className="text-[11px] leading-none">{item.label}</span>
                      </>
                    );
                  }}
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

