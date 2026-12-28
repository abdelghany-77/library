import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {
  ArrowRight,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Headphones,
  List,
  Moon,
  Plus,
  Quote,
  Settings2,
  Sun,
  Timer,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Book,
  BookContent,
  Bookmark as BookmarkItem,
  BookHighlight,
  ReaderFontFamily,
  ReaderSettings,
  ReaderTheme,
} from '../types/book';
import {
  estimateRemainingMinutes,
  findPageForCharOffset,
  paginateChapters,
  type PaginatedBookPage,
} from '../services/pagination';
import {playPaperTurnSound} from '../utils/paperSound';
import {saveLastPageSyncMirror} from '../services/storage';
import {hasBrokenArabicPdfTypography, PDFJS_DOC_OPTIONS} from '../services/bookParser';
import {registerBackHandler} from '../utils/backNavigation';
import {ambientAudio, type AmbientSoundId} from '../utils/ambientAudio';
import {FocusAmbientPanel, formatFocusCountdown} from './FocusAmbientPanel';
import {PdfPageCanvas} from './PdfPageCanvas';

interface BookReaderProps {
  book: Book;
  content: BookContent;
  initialPageOverride?: number;
  settings: ReaderSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onSaveProgress: (
    bookId: string,
    patch: Partial<Book>,
    sessionDelta?: {minutes: number; pagesTurned: number},
  ) => void;
  onClose: () => void;
}

const THEME_PALETTES: Record<
  ReaderTheme,
  {
    label: string;
    stageBg: string;
    paperBg: string;
    paperBackBg: string;
    ink: string;
    muted: string;
    border: string;
    swatch: string;
    isDark: boolean;
  }
> = {
  cream: {
    label: 'ورق كريمي',
    stageBg: '#DFD4C0',
    paperBg: '#F8F2E4',
    paperBackBg: '#EFE7D4',
    ink: '#241C16',
    muted: '#7B6B5A',
    border: '#D8CBB4',
    swatch: '#F8F2E4',
    isDark: false,
  },
  sepia: {
    label: 'ورق عتيق',
    stageBg: '#D4C5AA',
    paperBg: '#EFE3CA',
    paperBackBg: '#E4D5B8',
    ink: '#2E2218',
    muted: '#745E48',
    border: '#CCB99A',
    swatch: '#EFE3CA',
    isDark: false,
  },
  night: {
    label: 'ليلي دافئ',
    stageBg: '#0D0B0A',
    paperBg: '#191613',
    paperBackBg: '#13110E',
    ink: '#DDD3C4',
    muted: '#8F8273',
    border: '#2D2722',
    swatch: '#191613',
    isDark: true,
  },
  oled: {
    label: 'ليلي فاحم',
    stageBg: '#000000',
    paperBg: '#090908',
    paperBackBg: '#050505',
    ink: '#C9BFAF',
    muted: '#7A7063',
    border: '#1F1C19',
    swatch: '#090908',
    isDark: true,
  },
};

export function BookReader({
  book,
  content,
  initialPageOverride,
  settings,
  onUpdateSettings,
  onSaveProgress,
  onClose,
}: BookReaderProps) {
  const isRtl = book.direction === 'rtl';
  const palette = THEME_PALETTES[settings.theme];

  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState({width: 420, height: 640});
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfZoom, setPdfZoom] = useState(1);
  const [isDesktopWide, setIsDesktopWide] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 960 : false,
  );

  useEffect(() => {
    setPdfZoom(1);
  }, [book.id]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 960px)');
    const onChange = () => setIsDesktopWide(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isTwoPageSpread = isDesktopWide && settings.twoPageOnDesktop && content.kind === 'chapters';
  const pageStep = isTwoPageSpread ? 2 : 1;

  // Measure book page canvas for responsive reflow pagination
  useEffect(() => {
    const el = pageBoxRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 180) {
        setBoxSize({width: Math.round(rect.width), height: Math.round(rect.height)});
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isTwoPageSpread]);

  // Load PDF binary if this is a PDF book
  useEffect(() => {
    let active = true;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    if (content.kind === 'pdf' && content.pdfData) {
      const copy = content.pdfData.slice(0);
      loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(copy),
        ...PDFJS_DOC_OPTIONS,
      });
      loadingTask.promise
        .then(async (doc) => {
          if (!active) return;
          setPdfDoc(doc);
          // Silently detect if this already-saved PDF file itself has corrupted Calibre typography
          if (book.language === 'ar' && doc.numPages >= 5) {
            try {
              const meta = await doc.getMetadata().catch(() => null);
              const producer = String(
                (meta?.info as Record<string, unknown> | undefined)?.Producer || '',
              );
              const samplePages = [Math.min(6, doc.numPages), Math.min(10, doc.numPages)];
              let sample = '';
              for (const pNum of samplePages) {
                const pg = await doc.getPage(pNum);
                const tc = await pg.getTextContent();
                sample += tc.items.map((i) => ('str' in i ? i.str : '')).join('');
              }
              if (active && hasBrokenArabicPdfTypography(sample, producer)) {
                setResumeToast(
                  'ملاحظة: ملف PDF هذا به تقطّع حروف من مصدره الأصلي — يمكنك تحميل «نسخة سليمة» من تبويب استكشاف.',
                );
              }
            } catch {
              // optional diagnostic only
            }
          }
        })
        .catch(() => {
          // handled gracefully
        });
    }
    return () => {
      active = false;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [content]);

  // Re-trigger pagination once Google WebFonts finish loading so Canvas metrics use exact Amiri/Cairo/Lora widths
  const [fontsLoadedTick, setFontsLoadedTick] = useState(0);
  useEffect(() => {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => setFontsLoadedTick((t) => t + 1));
    }
  }, [settings.fontFamily]);

  // Lock background page scroll so no outer browser scrollbar appears beside the physical book
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Reflowable book pages (each page gets half-width when showing an open two-page spread)
  const singlePageWidth = isTwoPageSpread ? Math.floor(boxSize.width / 2) : boxSize.width;
  const pages: PaginatedBookPage[] = useMemo(() => {
    if (content.kind !== 'chapters' || !content.chapters) return [];
    void fontsLoadedTick;
    return paginateChapters(content.chapters, {
      pageWidth: singlePageWidth,
      pageHeight: boxSize.height,
      fontSize: settings.fontSize,
      lineHeight: settings.lineHeight,
      margin: settings.margin,
      language: book.language,
      fontFamily: settings.fontFamily,
    });
  }, [
    content,
    singlePageWidth,
    boxSize.height,
    settings.fontSize,
    settings.lineHeight,
    settings.margin,
    settings.fontFamily,
    book.language,
    fontsLoadedTick,
  ]);

  const totalPages =
    content.kind === 'pdf'
      ? pdfDoc?.numPages || content.pdfPageCount || book.totalPages || 1
      : Math.max(1, pages.length);

  // Anchor char offset so changing font size or screen orientation keeps exact reading position
  const anchorCharRef = useRef<number>(book.charOffset || 0);
  const initializedRef = useRef<boolean>(false);

  const [currentPage, setCurrentPage] = useState<number>(() => {
    if (typeof initialPageOverride === 'number') {
      return Math.max(0, Math.min(book.totalPages - 1, initialPageOverride));
    }
    return Math.max(0, book.currentPage || 0);
  });

  // Restore exact last-page / sentence on initial mount or reflow
  useEffect(() => {
    if (content.kind !== 'chapters' || pages.length === 0) return;

    if (!initializedRef.current) {
      initializedRef.current = true;
      if (typeof initialPageOverride === 'number') {
        const clamped = Math.max(0, Math.min(pages.length - 1, initialPageOverride));
        setCurrentPage(clamped);
        anchorCharRef.current = pages[clamped]?.charStart || 0;
      } else if (book.charOffset > 0) {
        const mapped = findPageForCharOffset(pages, book.charOffset);
        setCurrentPage(mapped);
        anchorCharRef.current = book.charOffset;
      } else {
        const clamped = Math.max(0, Math.min(pages.length - 1, book.currentPage || 0));
        setCurrentPage(clamped);
        anchorCharRef.current = pages[clamped]?.charStart || 0;
      }
      return;
    }

    // Reflow occurred (font size / line height / resize): preserve exact reading sentence
    const reflowedIndex = findPageForCharOffset(pages, anchorCharRef.current);
    setCurrentPage(reflowedIndex);
  }, [pages, content.kind, book.charOffset, book.currentPage, initialPageOverride]);

  // HUD & Drawers State
  const [hudVisible, setHudVisible] = useState(false);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [showFocusSheet, setShowFocusSheet] = useState(false);
  const [showDrawer, setShowDrawer] = useState<'toc' | 'bookmarks' | 'highlights' | null>(null);
  const [showQuoteInput, setShowQuoteInput] = useState(false);
  const [quoteText, setQuoteText] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(book.bookmarks || []);
  const [highlights, setHighlights] = useState<BookHighlight[]>(book.highlights || []);

  // Focus Mode Timer & Offline Ambient Soundscape State
  const [focusPresetMins, setFocusPresetMins] = useState(25);
  const [focusRemainingSecs, setFocusRemainingSecs] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);
  const [ambientSound, setAmbientSound] = useState<AmbientSoundId>('off');
  const [ambientVolume, setAmbientVolume] = useState(0.45);

  const [resumeToast, setResumeToast] = useState<string | null>(() =>
    book.currentPage > 0 && initialPageOverride === undefined
      ? `تم استئناف القراءة من الصفحة ${book.currentPage + 1}`
      : null,
  );

  useEffect(() => {
    if (!resumeToast) return;
    const t = setTimeout(() => setResumeToast(null), 2600);
    return () => clearTimeout(t);
  }, [resumeToast]);

  // Countdown tick for active Focus Reading Session
  useEffect(() => {
    if (!focusRunning) return;
    const timer = window.setInterval(() => {
      setFocusRemainingSecs((prev) => {
        if (prev <= 1) {
          setFocusRunning(false);
          ambientAudio.playCompletionChime();
          setResumeToast(`أحسنت! أتممت جلسة تركيز لمدة ${focusPresetMins} دقيقة`);
          return focusPresetMins * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [focusRunning, focusPresetMins]);

  // Always stop ambient audio cleanly when exiting the reader
  useEffect(() => {
    return () => {
      ambientAudio.stop();
    };
  }, []);

  const handleSelectAmbientSound = useCallback(
    (sound: AmbientSoundId) => {
      setAmbientSound(sound);
      if (sound === 'off') {
        ambientAudio.stop();
      } else {
        ambientAudio.start(sound, ambientVolume);
      }
    },
    [ambientVolume],
  );

  const handleChangeAmbientVolume = useCallback((vol: number) => {
    setAmbientVolume(vol);
    ambientAudio.setVolume(vol);
  }, []);

  const handleSelectFocusPreset = useCallback((mins: number) => {
    setFocusPresetMins(mins);
    setFocusRemainingSecs(mins * 60);
    setFocusRunning(false);
  }, []);

  const handleToggleFocusTimer = useCallback(() => {
    setFocusRunning((running) => {
      if (!running && focusRemainingSecs <= 0) {
        setFocusRemainingSecs(focusPresetMins * 60);
      }
      return !running;
    });
  }, [focusPresetMins, focusRemainingSecs]);

  const handleResetFocusTimer = useCallback(() => {
    setFocusRunning(false);
    setFocusRemainingSecs(focusPresetMins * 60);
  }, [focusPresetMins]);

  // Close open reader panels/drawers first when Android hardware Back is pressed
  useEffect(() => {
    if (!showQuoteInput && !showSettingsSheet && !showFocusSheet && !showDrawer) return;
    return registerBackHandler(() => {
      if (showQuoteInput) {
        setShowQuoteInput(false);
        return true;
      }
      if (showFocusSheet) {
        setShowFocusSheet(false);
        return true;
      }
      if (showSettingsSheet) {
        setShowSettingsSheet(false);
        return true;
      }
      if (showDrawer) {
        setShowDrawer(null);
        return true;
      }
      return false;
    });
  }, [showQuoteInput, showFocusSheet, showSettingsSheet, showDrawer]);

  // 3D Interactive Page-Turn Physics State
  // flipDirection: 'next' flips the current leaf away to reveal next page;
  // 'prev' flips the previous leaf back over the current page.
  const [flipState, setFlipState] = useState<{
    active: boolean;
    direction: 'next' | 'prev';
    progress: number; // 0..1
    animating: boolean;
  }>({
    active: false,
    direction: 'next',
    progress: 0,
    animating: false,
  });

  const dragRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    startTime: number;
    dragging: boolean;
    direction: 'next' | 'prev' | null;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    dragging: false,
    direction: null,
  });

  const [returnPage, setReturnPage] = useState<number | null>(null);
  const readingSecondsRef = useRef<number>(book.readingSeconds || 0);
  const latestPageRef = useRef<number>(currentPage);
  latestPageRef.current = currentPage;

  // Persist exact last-page reached immediately to IndexedDB + synchronous mobile mirror
  const persistCurrentPosition = useCallback(
    (pageIdx: number, turnedDelta = 0) => {
      const clamped = Math.max(0, Math.min(totalPages - 1, pageIdx));
      const pageObj = pages[clamped];
      const charOffset = pageObj ? pageObj.charStart : 0;
      anchorCharRef.current = charOffset;

      const percent = totalPages <= 1 ? 100 : Math.round(((clamped + 1) / totalPages) * 100);
      const isFinished = clamped >= totalPages - 1 && totalPages > 1;
      const now = Date.now();
      const chapterTitle =
        content.kind === 'pdf' ? `الصفحة ${clamped + 1}` : pageObj?.chapterTitle;

      saveLastPageSyncMirror(book.id, {
        currentPage: clamped,
        totalPages,
        currentChapterIndex: pageObj?.chapterIndex ?? 0,
        currentChapterTitle: chapterTitle,
        charOffset,
        progressPercent: percent,
        readingSeconds: readingSecondsRef.current,
        lastReadAt: now,
      });

      onSaveProgress(
        book.id,
        {
          currentPage: clamped,
          totalPages,
          currentChapterIndex: pageObj?.chapterIndex ?? 0,
          currentChapterTitle: chapterTitle,
          charOffset,
          progressPercent: percent,
          lastReadAt: now,
          status: isFinished ? 'finished' : 'reading',
          completedAt: isFinished ? now : book.completedAt || null,
          readingSeconds: readingSecondsRef.current,
        },
        turnedDelta > 0 ? {minutes: 0, pagesTurned: turnedDelta} : undefined,
      );
    },
    [book.id, book.completedAt, content.kind, onSaveProgress, pages, totalPages],
  );

  // Live Reading Time Tracker & guaranteed synchronous save on background/exit
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      readingSecondsRef.current += 15;
      persistCurrentPosition(latestPageRef.current, 0);
      onSaveProgress(
        book.id,
        {
          readingSeconds: readingSecondsRef.current,
          lastReadAt: Date.now(),
        },
        {minutes: 0.25, pagesTurned: 0},
      );
    }, 15000);

    const flushCheckpoint = () => {
      persistCurrentPosition(latestPageRef.current, 0);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushCheckpoint();
    };

    window.addEventListener('pagehide', flushCheckpoint);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', flushCheckpoint);
      document.removeEventListener('visibilitychange', handleVisibility);
      flushCheckpoint();
    };
  }, [book.id, onSaveProgress, persistCurrentPosition]);

  const commitTurn = useCallback(
    (dir: 'next' | 'prev') => {
      const rawTarget = dir === 'next' ? currentPage + pageStep : currentPage - pageStep;
      const target = Math.max(0, Math.min(totalPages - 1, rawTarget));
      if (target === currentPage) return;

      if (settings.soundEnabled) playPaperTurnSound();

      if (settings.flipMode === 'fade') {
        setCurrentPage(target);
        persistCurrentPosition(target, pageStep);
        return;
      }

      setFlipState({active: true, direction: dir, progress: 0.02, animating: true});
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setFlipState({active: true, direction: dir, progress: 1, animating: true});
        });
      });

      setTimeout(() => {
        setCurrentPage(target);
        persistCurrentPosition(target, pageStep);
        setFlipState({active: false, direction: 'next', progress: 0, animating: false});
      }, 420);
    },
    [
      currentPage,
      pageStep,
      totalPages,
      settings.soundEnabled,
      settings.flipMode,
      persistCurrentPosition,
    ],
  );

  // Keyboard navigation (RTL & LTR aware)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showDrawer || showSettingsSheet || showQuoteInput) {
        if (e.key === 'Escape') {
          setShowDrawer(null);
          setShowSettingsSheet(false);
          setShowQuoteInput(false);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        commitTurn(isRtl ? 'prev' : 'next');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commitTurn(isRtl ? 'next' : 'prev');
      } else if (e.key === ' ') {
        e.preventDefault();
        commitTurn('next');
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitTurn, isRtl, onClose, showDrawer, showSettingsSheet, showQuoteInput]);

  // Interactive Pointer / Touch Drag Handlers for realistic page-curl
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (flipState.animating || showDrawer || showSettingsSheet || showQuoteInput) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
      dragging: false,
      direction: null,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId || flipState.animating) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    // When a PDF page is zoomed in, let the user pan/scroll freely without flipping the page
    if (content.kind === 'pdf' && pdfZoom > 1.02) return;

    if (!drag.dragging) {
      if (Math.abs(dx) < 12 || Math.abs(dy) > Math.abs(dx) * 1.25) return;
      // Determine physical page direction:
      // RTL Arabic book: dragging RIGHT (dx > 0) pulls left edge toward right spine -> NEXT page
      // LTR English book: dragging LEFT (dx < 0) pulls right edge toward left spine -> NEXT page
      const desiredDir: 'next' | 'prev' = isRtl
        ? dx > 0
          ? 'next'
          : 'prev'
        : dx < 0
          ? 'next'
          : 'prev';

      if (desiredDir === 'next' && currentPage >= totalPages - 1) return;
      if (desiredDir === 'prev' && currentPage <= 0) return;

      drag.dragging = true;
      drag.direction = desiredDir;
      setHudVisible(false);
    }

    if (drag.dragging && drag.direction) {
      const width = Math.max(240, boxSize.width);
      const rawDist = isRtl
        ? drag.direction === 'next'
          ? dx
          : -dx
        : drag.direction === 'next'
          ? -dx
          : dx;
      const progress = Math.max(0.01, Math.min(0.99, rawDist / (width * 0.72)));
      setFlipState({
        active: true,
        direction: drag.direction,
        progress,
        animating: false,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId) return;
    dragRef.current.pointerId = null;

    const totalMove = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (content.kind === 'pdf' && pdfZoom > 1.02 && totalMove > 10) {
      return;
    }

    if (drag.dragging && drag.direction) {
      const dir = drag.direction;
      const elapsed = Math.max(1, Date.now() - drag.startTime);
      const dx = Math.abs(e.clientX - drag.startX);
      const velocity = dx / elapsed;
      const shouldComplete = flipState.progress > 0.24 || velocity > 0.45;

      if (shouldComplete) {
        if (settings.soundEnabled) playPaperTurnSound();
        setFlipState({active: true, direction: dir, progress: 1, animating: true});
        const rawNext = dir === 'next' ? currentPage + pageStep : currentPage - pageStep;
        const nextIdx = Math.max(0, Math.min(totalPages - 1, rawNext));
        setTimeout(() => {
          setCurrentPage(nextIdx);
          persistCurrentPosition(nextIdx, pageStep);
          setFlipState({active: false, direction: 'next', progress: 0, animating: false});
        }, 320);
      } else {
        setFlipState({active: true, direction: dir, progress: 0, animating: true});
        setTimeout(() => {
          setFlipState({active: false, direction: 'next', progress: 0, animating: false});
        }, 240);
      }
      return;
    }

    // Simple Tap Zones: Outer 24% -> Next, Inner 24% -> Prev, Center -> Toggle HUD
    const rect = pageBoxRef.current?.getBoundingClientRect();
    if (!rect) return;
    const relX = (e.clientX - rect.left) / rect.width;
    if (content.kind === 'pdf' && pdfZoom > 1.02) {
      setHudVisible((v) => !v);
      return;
    }
    if (relX < 0.24) {
      // Left edge tapped: Next for RTL Arabic, Prev for LTR English
      commitTurn(isRtl ? 'next' : 'prev');
    } else if (relX > 0.76) {
      // Right edge tapped: Prev for RTL Arabic, Next for LTR English
      commitTurn(isRtl ? 'prev' : 'next');
    } else {
      setHudVisible((v) => !v);
    }
  };

  // Current page bookmark check & toggle
  const currentPageBookmark = bookmarks.find((b) => b.pageIndex === currentPage);

  const toggleBookmark = () => {
    let nextList: BookmarkItem[];
    if (currentPageBookmark) {
      nextList = bookmarks.filter((b) => b.id !== currentPageBookmark.id);
    } else {
      const pageObj = pages[currentPage];
      const excerpt =
        content.kind === 'pdf'
          ? `صفحة ${currentPage + 1} من مستند ${book.title}`
          : (pageObj?.paragraphs[0] || '').slice(0, 120);
      const created: BookmarkItem = {
        id: `bm-${Date.now()}`,
        pageIndex: currentPage,
        chapterTitle:
          content.kind === 'pdf'
            ? `صفحة ${currentPage + 1}`
            : pageObj?.chapterTitle || book.title,
        excerpt,
        createdAt: Date.now(),
      };
      nextList = [created, ...bookmarks];
    }
    setBookmarks(nextList);
    onSaveProgress(book.id, {bookmarks: nextList});
  };

  const handleSaveQuote = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quoteText.trim();
    if (!cleaned) return;
    const pageObj = pages[currentPage];
    const item: BookHighlight = {
      id: `hl-${Date.now()}`,
      pageIndex: currentPage,
      chapterTitle:
        content.kind === 'pdf' ? `صفحة ${currentPage + 1}` : pageObj?.chapterTitle || book.title,
      text: cleaned,
      note: quoteNote.trim() || undefined,
      createdAt: Date.now(),
    };
    const nextList = [item, ...highlights];
    setHighlights(nextList);
    onSaveProgress(book.id, {highlights: nextList});
    setQuoteText('');
    setQuoteNote('');
    setShowQuoteInput(false);
  };

  const jumpToPage = (pageIdx: number) => {
    const clamped = Math.max(0, Math.min(totalPages - 1, pageIdx));
    if (clamped !== currentPage) {
      setReturnPage(currentPage);
    }
    setCurrentPage(clamped);
    persistCurrentPosition(clamped, 0);
    setShowDrawer(null);
  };

  const jumpToChapter = (chapterIndex: number) => {
    const found = pages.findIndex((p) => p.chapterIndex === chapterIndex);
    if (found >= 0) jumpToPage(found);
  };

  // Font CSS class
  const readerFontClass =
    book.language === 'en' && settings.fontFamily === 'amiri'
      ? 'font-english-book'
      : settings.fontFamily === 'cairo'
        ? 'font-arabic-modern'
        : settings.fontFamily === 'lora'
          ? 'font-english-book'
          : 'font-arabic-book';

  const padXClass =
    settings.margin === 'compact'
      ? 'px-5 sm:px-8'
      : settings.margin === 'wide'
        ? 'px-10 sm:px-14'
        : 'px-7 sm:px-11';

  // Helper to render any single book page face cleanly (supports spine on either side for two-page spreads)
  const renderPageFace = (pageIdx: number, spineSideOverride?: 'left' | 'right') => {
    if (pageIdx < 0 || pageIdx >= totalPages) {
      return (
        <div
          className="paper-grain relative h-full w-full select-none"
          style={{backgroundColor: palette.paperBg}}
        />
      );
    }

    const clamped = pageIdx;
    const pageObj = pages[clamped];
    const hasBm = bookmarks.some((b) => b.pageIndex === clamped);
    const spineSide = spineSideOverride || (isRtl ? 'right' : 'left');

    return (
      <div
        className="paper-grain relative flex h-full w-full flex-col justify-between overflow-hidden select-none"
        style={{
          backgroundColor: palette.paperBg,
          color: palette.ink,
        }}
      >
        {/* Physical curved book spine gutter shadow */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 z-10 ${
            content.kind === 'pdf' ? 'w-4' : 'w-9'
          } ${spineSide === 'right' ? 'right-0' : 'left-0'}`}
          style={{
            background:
              spineSide === 'right'
                ? `linear-gradient(to left, rgba(20,12,4,${palette.isDark ? 0.58 : 0.16}) 0%, rgba(20,12,4,${palette.isDark ? 0.22 : 0.05}) 45%, transparent 100%)`
                : `linear-gradient(to right, rgba(20,12,4,${palette.isDark ? 0.58 : 0.16}) 0%, rgba(20,12,4,${palette.isDark ? 0.22 : 0.05}) 45%, transparent 100%)`,
          }}
        />

        {/* Crimson silk bookmark ribbon when bookmarked */}
        {hasBm && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-0 z-20 h-11 w-4 bg-[#8F2D2D] shadow-md ${
              isRtl ? 'left-7' : 'right-7'
            }`}
            style={{clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%)'}}
          />
        )}

        {/* Quiet Running Book Header */}
        <div
          className={`relative z-10 flex items-center justify-between ${
            content.kind === 'pdf' ? 'pt-2 pb-0.5 px-4' : `pt-3.5 pb-1.5 ${padXClass}`
          }`}
          style={{color: palette.muted}}
        >
          <span className="text-[11px] truncate max-w-[68%]">
            {content.kind === 'pdf' ? book.title : pageObj?.chapterTitle || book.title}
          </span>
          <span className="text-[11px] tabular-nums shrink-0">
            {Math.round(((clamped + 1) / totalPages) * 100)}%
          </span>
        </div>

        {/* Page Body */}
        {content.kind === 'pdf' ? (
          <div className="relative z-10 flex-1 min-h-0">
            <PdfPageCanvas
              pdfDoc={pdfDoc}
              pageNumber={clamped + 1}
              theme={settings.theme}
              paperBg={palette.paperBg}
              inkColor={palette.ink}
              zoom={pdfZoom}
            />
          </div>
        ) : (
          <div
            dir={book.direction}
            className={`relative z-10 flex-1 min-h-0 overflow-hidden ${padXClass} py-1 ${readerFontClass}`}
            style={{
              fontSize: `${settings.fontSize}px`,
              lineHeight: settings.lineHeight,
            }}
          >
            {pageObj?.isChapterStart && (
              <div className="mb-3.5 pt-1 text-center">
                <h2
                  className="font-bold leading-snug text-balance"
                  style={{fontSize: `${Math.round(settings.fontSize * 1.2)}px`}}
                >
                  {pageObj.chapterTitle}
                </h2>
                <div
                  className="mx-auto mt-2 h-px w-14 opacity-35"
                  style={{backgroundColor: palette.ink}}
                />
              </div>
            )}

            <div className="space-y-2.5 text-justify">
              {(pageObj?.paragraphs || []).map((para, idx) => (
                <p
                  key={idx}
                  className={idx === 0 && pageObj?.isChapterStart ? '' : 'indent-4'}
                >
                  {para}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Classical Folio Page Number Footer (explicit LTR to prevent BiDi reversal) */}
        <div
          className={`relative z-10 flex items-center justify-center text-xs tabular-nums ${
            content.kind === 'pdf' ? 'pb-2 pt-0.5 px-4' : `pb-3.5 pt-1.5 ${padXClass}`
          }`}
          style={{color: palette.muted}}
        >
          <span dir="ltr">
            — {clamped + 1} / {totalPages} —
          </span>
        </div>
      </div>
    );
  };

  // Compute 3D turning leaf rotation and dynamic lighting
  // RTL Arabic book spine is on the RIGHT (`transformOrigin: 'right center'`).
  // Turning NEXT rotates the leaf from 0deg -> +175deg (swinging from left edge over to the right spine).
  // Turning PREV starts at +175deg and swings back to 0deg.
  // LTR English book spine is on the LEFT (`transformOrigin: 'left center'`).
  // Turning NEXT rotates the leaf from 0deg -> -175deg.
  const isTurningNext = flipState.active && flipState.direction === 'next';
  const isTurningPrev = flipState.active && flipState.direction === 'prev';

  const basePageIndex = isTurningNext ? Math.min(totalPages - 1, currentPage + 1) : currentPage;
  const leafPageIndex = isTurningNext
    ? currentPage
    : isTurningPrev
      ? Math.max(0, currentPage - 1)
      : currentPage;

  const flipAngle = isTurningNext
    ? (isRtl ? 1 : -1) * flipState.progress * 176
    : isTurningPrev
      ? (isRtl ? 1 : -1) * (1 - flipState.progress) * 176
      : 0;

  const underShadowOpacity = flipState.active
    ? Math.sin(flipState.progress * Math.PI) * (palette.isDark ? 0.65 : 0.34)
    : 0;

  const leafHighlightPos = Math.round(flipState.progress * 100);
  const progressPercent = totalPages <= 1 ? 100 : Math.round(((currentPage + 1) / totalPages) * 100);
  const remainingMins = estimateRemainingMinutes(currentPage, totalPages);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden transition-colors duration-300"
      style={{backgroundColor: palette.stageBg}}
    >
      {/* Brightness & Night Blue-Light Warmth Comfort Overlay (GPU-fast, zero blend-mode readback) */}
      {settings.warmth > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-40 transition-opacity duration-200"
          style={{
            backgroundColor: '#FF9A28',
            opacity: settings.warmth / 340,
          }}
        />
      )}
      {settings.brightness < 100 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-40 bg-black transition-opacity duration-200"
          style={{opacity: (100 - settings.brightness) / 100}}
        />
      )}

      {/* Subtle Resume Toast */}
      {resumeToast && (
        <div className="pointer-events-none fixed top-6 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#241C16]/90 text-[#F6F0E4] px-4 py-2 text-xs font-medium shadow-lg backdrop-blur-xs whitespace-nowrap">
          {resumeToast}
        </div>
      )}

      {/* PHYSICAL BOOK STAGE */}
      <div className="relative flex flex-1 items-center justify-center p-0 sm:p-5 md:p-7 overflow-hidden">
        <div
          ref={pageBoxRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`book-stage relative h-full w-full sm:rounded-sm touch-pan-y cursor-pointer ${
            isTwoPageSpread
              ? 'max-w-[980px] max-h-[760px] page-stack-left page-stack-right'
              : `sm:max-w-[540px] sm:max-h-[820px] ${
                  isRtl ? 'sm:page-stack-left' : 'sm:page-stack-right'
                }`
          }`}
          style={{
            border: `1px solid ${palette.border}`,
          }}
        >
          {isTwoPageSpread ? (
            /* OPEN TWO-PAGE PHYSICAL BOOK SPREAD ON DESKTOP */
            <div dir="ltr" className="relative grid h-full w-full grid-cols-2 overflow-hidden sm:rounded-sm">
              {/* Left Physical Half (Page N+1 in RTL Arabic, Page N in LTR English) */}
              <div className="relative h-full w-full overflow-hidden">
                {renderPageFace(
                  isRtl
                    ? isTurningNext
                      ? currentPage + 3
                      : currentPage + 1
                    : isTurningPrev
                      ? Math.max(0, currentPage - 2)
                      : currentPage,
                  'right',
                )}
              </div>

              {/* Right Physical Half (Page N in RTL Arabic, Page N+1 in LTR English) */}
              <div className="relative h-full w-full overflow-hidden">
                {renderPageFace(
                  isRtl
                    ? isTurningPrev
                      ? Math.max(0, currentPage - 2)
                      : currentPage
                    : isTurningNext
                      ? currentPage + 3
                      : currentPage + 1,
                  'left',
                )}
              </div>

              {/* Center Book Binding Crease Hairline */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 z-20 w-px opacity-30"
                style={{backgroundColor: palette.ink}}
              />

              {/* 3D Turning Half-Leaf across Center Spine */}
              {flipState.active && (
                <div
                  className="book-leaf pointer-events-none absolute inset-y-0 z-30 w-1/2"
                  style={{
                    left: isRtl ? '0%' : '50%',
                    transformOrigin: isRtl ? 'right center' : 'left center',
                    transform: `rotateY(${flipAngle}deg)`,
                    transition: flipState.animating
                      ? 'transform 400ms cubic-bezier(0.22, 0.61, 0.36, 1)'
                      : 'none',
                  }}
                >
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{backfaceVisibility: 'hidden'}}
                  >
                    {renderPageFace(
                      isTurningNext
                        ? currentPage + 1
                        : Math.max(0, currentPage - 1),
                      isRtl ? 'right' : 'left',
                    )}
                  </div>
                  <div
                    className="book-leaf-back paper-grain absolute inset-0 overflow-hidden"
                    style={{
                      backgroundColor: palette.paperBackBg,
                    }}
                  >
                    {renderPageFace(
                      isTurningNext
                        ? currentPage + 2
                        : Math.max(0, currentPage - 2),
                      isRtl ? 'left' : 'right',
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* SINGLE PHYSICAL PAGE ON MOBILE / COMPACT MODE */
            <>
              {/* Base / Underlying Page */}
              <div className="absolute inset-0 overflow-hidden sm:rounded-sm">
                {renderPageFace(basePageIndex)}

                {/* Dynamic cast shadow from the turning paper leaf onto the page beneath */}
                {flipState.active && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-30"
                    style={{
                      background: isRtl
                        ? `linear-gradient(to left, rgba(0,0,0,${underShadowOpacity}) 0%, rgba(0,0,0,${underShadowOpacity * 0.45}) 35%, transparent 78%)`
                        : `linear-gradient(to right, rgba(0,0,0,${underShadowOpacity}) 0%, rgba(0,0,0,${underShadowOpacity * 0.45}) 35%, transparent 78%)`,
                    }}
                  />
                )}
              </div>

              {/* 3D Turning Paper Leaf */}
              {flipState.active && (
                <div
                  className="book-leaf pointer-events-none absolute inset-0 z-30"
                  style={{
                    transformOrigin: isRtl ? 'right center' : 'left center',
                    transform: `rotateY(${flipAngle}deg)`,
                    transition: flipState.animating
                      ? 'transform 400ms cubic-bezier(0.22, 0.61, 0.36, 1)'
                      : 'none',
                  }}
                >
                  {/* Front of turning leaf */}
                  <div
                    className="absolute inset-0 overflow-hidden sm:rounded-sm"
                    style={{backfaceVisibility: 'hidden'}}
                  >
                    {renderPageFace(leafPageIndex)}
                    {/* Moving specular highlight & fold crease across turning leaf */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 z-20"
                      style={{
                        background: `linear-gradient(${isRtl ? '90deg' : '270deg'}, transparent ${Math.max(
                          0,
                          leafHighlightPos - 28,
                        )}%, rgba(255,255,255,${palette.isDark ? 0.06 : 0.22}) ${leafHighlightPos}%, rgba(0,0,0,${
                          palette.isDark ? 0.35 : 0.14
                        }) ${Math.min(100, leafHighlightPos + 16)}%, transparent 100%)`,
                      }}
                    />
                  </div>

                  {/* Backside of turning leaf (textured paper reverse visible past 90deg) */}
                  <div
                    className="book-leaf-back paper-grain absolute inset-0 sm:rounded-sm"
                    style={{
                      backgroundColor: palette.paperBackBg,
                      borderLeft: `1px solid ${palette.border}`,
                      borderRight: `1px solid ${palette.border}`,
                      boxShadow: 'inset 0 0 28px rgba(0,0,0,0.14)',
                    }}
                  />
                </div>
              )}
            </>
          )}

          {/* Hairline bottom progress rim visible even when HUD is hidden */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-[2px] bg-black/10 dark:bg-white/10">
            <div
              className="h-full bg-[#9A5B25] dark:bg-[#C98A4B] transition-all duration-300"
              style={{width: `${progressPercent}%`}}
            />
          </div>
        </div>

        {/* Desktop Outer Prev/Next Quiet Arrows (outside physical page) */}
        <button
          type="button"
          onClick={() => commitTurn(isRtl ? 'prev' : 'next')}
          aria-label={isRtl ? 'الصفحة السابقة' : 'الصفحة التالية'}
          className="hidden md:flex fixed right-6 top-1/2 -translate-y-1/2 h-12 w-12 items-center justify-center rounded-full bg-black/10 hover:bg-black/20 dark:bg-white/10 dark:hover:bg-white/20 backdrop-blur-xs transition-colors"
          style={{color: palette.ink}}
        >
          <ChevronRight className="h-6 w-6" />
        </button>
        <button
          type="button"
          onClick={() => commitTurn(isRtl ? 'next' : 'prev')}
          aria-label={isRtl ? 'الصفحة التالية' : 'الصفحة السابقة'}
          className="hidden md:flex fixed left-6 top-1/2 -translate-y-1/2 h-12 w-12 items-center justify-center rounded-full bg-black/10 hover:bg-black/20 dark:bg-white/10 dark:hover:bg-white/20 backdrop-blur-xs transition-colors"
          style={{color: palette.ink}}
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
      </div>

      {/* FLOATING TOP READING HUD (Tap center to toggle) */}
      <header
        className={`fixed inset-x-0 top-0 z-40 pt-safe transition-all duration-200 ${
          hudVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
        }`}
        style={{
          backgroundColor: palette.isDark ? 'rgba(20,18,16,0.94)' : 'rgba(246,240,228,0.95)',
          color: palette.ink,
          borderBottom: `1px solid ${palette.border}`,
        }}
      >
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-2 px-3">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="العودة للمكتبة"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
            >
              <ArrowRight className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{book.title}</p>
              <p className="text-[11px] opacity-70 truncate tabular-nums">
                صفحة {currentPage + 1} من {totalPages} · متبقي ~{remainingMins} د
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowFocusSheet(true)}
              aria-label="وضع التركيز والأصوات المحيطة"
              title="وضع التركيز والأصوات المحيطة"
              className={`min-h-[44px] min-w-[44px] px-2 flex items-center justify-center gap-1 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer ${
                focusRunning || ambientSound !== 'off' ? 'text-[#C98A4B]' : ''
              }`}
            >
              <Headphones className="h-5 w-5" />
              {focusRunning && (
                <span className="text-[11px] font-bold tabular-nums hidden sm:inline">
                  {formatFocusCountdown(focusRemainingSecs)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowDrawer('toc')}
              aria-label="الفهرس والعلامات"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <List className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={toggleBookmark}
              aria-label={currentPageBookmark ? 'إزالة العلامة المرجعية' : 'حفظ علامة مرجعية'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <Bookmark
                className="h-5 w-5"
                fill={currentPageBookmark ? '#8F2D2D' : 'none'}
                color={currentPageBookmark ? '#8F2D2D' : 'currentColor'}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                const pageObj = pages[currentPage];
                setQuoteText((pageObj?.paragraphs[0] || '').slice(0, 180));
                setShowQuoteInput(true);
              }}
              aria-label="حفظ اقتباس من هذه الصفحة"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <Quote className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  theme: palette.isDark ? 'cream' : 'night',
                })
              }
              aria-label="تبديل الوضع الليلي"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              {palette.isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Quiet corner status chip when HUD is hidden & Focus Timer or Ambient Audio is active */}
      {!hudVisible && (focusRunning || ambientSound !== 'off') && (
        <button
          type="button"
          onClick={() => setShowFocusSheet(true)}
          aria-label="فتح لوحة التركيز والأصوات"
          className="fixed top-3 left-3 z-30 min-h-[34px] px-3 rounded-xl border text-[11px] font-bold tabular-nums inline-flex items-center gap-1.5 shadow-sm transition-opacity opacity-85 hover:opacity-100 cursor-pointer"
          style={{
            backgroundColor: palette.isDark ? 'rgba(25,22,19,0.9)' : 'rgba(248,242,228,0.92)',
            color: palette.ink,
            borderColor: palette.border,
          }}
        >
          {focusRunning ? (
            <>
              <Timer className="h-3.5 w-3.5 text-[#C98A4B]" />
              <span>{formatFocusCountdown(focusRemainingSecs)}</span>
            </>
          ) : (
            <Headphones className="h-3.5 w-3.5 text-[#C98A4B]" />
          )}
          {ambientSound !== 'off' && focusRunning && (
            <Headphones className="h-3 w-3 opacity-70" />
          )}
        </button>
      )}

      {/* FLOATING BOTTOM SCRUBBER & CONTROLS HUD */}
      <footer
        className={`fixed inset-x-0 bottom-0 z-40 pb-safe transition-all duration-200 ${
          hudVisible ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
        }`}
        style={{
          backgroundColor: palette.isDark ? 'rgba(20,18,16,0.94)' : 'rgba(246,240,228,0.95)',
          color: palette.ink,
          borderTop: `1px solid ${palette.border}`,
        }}
      >
        <div className="mx-auto max-w-3xl px-4 py-3 space-y-3">
          {/* Return-to-previous-page undo bar when jumping via TOC / bookmarks / scrubber */}
          {returnPage !== null && returnPage !== currentPage && (
            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  const target = returnPage;
                  setReturnPage(null);
                  setCurrentPage(target);
                  persistCurrentPosition(target, 0);
                }}
                className="min-h-[34px] px-3.5 rounded-lg bg-[#9A5B25]/15 text-[#9A5B25] dark:text-[#D59656] text-xs font-bold hover:bg-[#9A5B25]/25 transition-colors tabular-nums"
              >
                العودة إلى الصفحة {returnPage + 1}
              </button>
            </div>
          )}

          {/* Interactive Page Scrubber */}
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold tabular-nums w-12 text-center">
              {currentPage + 1}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(0, totalPages - 1)}
              value={currentPage}
              onChange={(e) => {
                const idx = Number(e.target.value);
                if (returnPage === null && Math.abs(idx - currentPage) > 1) {
                  setReturnPage(currentPage);
                }
                setCurrentPage(idx);
                persistCurrentPosition(idx, 0);
              }}
              aria-label="الانتقال السريع بين الصفحات"
              className="flex-1 accent-[#9A5B25] cursor-pointer"
            />
            <span className="text-xs opacity-70 tabular-nums w-12 text-center">
              {totalPages}
            </span>
          </div>

          {/* Bottom Quick Row */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => commitTurn('prev')}
              disabled={currentPage <= 0}
              className="min-h-[40px] px-3 rounded-xl text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors whitespace-nowrap"
            >
              السابقة
            </button>

            <div className="flex items-center gap-1.5">
              {content.kind === 'pdf' && (
                <div className="flex items-center rounded-xl bg-black/5 dark:bg-white/10 px-1">
                  <button
                    type="button"
                    onClick={() => setPdfZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                    disabled={pdfZoom <= 1}
                    aria-label="تصغير الصفحة"
                    className="min-h-[38px] min-w-[34px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfZoom(1)}
                    aria-label="إعادة التكبير للوضع الافتراضي"
                    className="min-h-[38px] px-1.5 text-[11px] font-bold tabular-nums"
                  >
                    {Math.round(pdfZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
                    disabled={pdfZoom >= 2}
                    aria-label="تكبير الصفحة"
                    className="min-h-[38px] min-w-[34px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => onUpdateSettings({soundEnabled: !settings.soundEnabled})}
                aria-label="صوت تقليب الورق"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                {settings.soundEnabled ? (
                  <Volume2 className="h-4 w-4 text-[#9A5B25]" />
                ) : (
                  <VolumeX className="h-4 w-4 opacity-60" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowSettingsSheet(true)}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#9A5B25] text-[#FAF4EA] text-xs font-bold flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                <Settings2 className="h-4 w-4" />
                <span>{content.kind === 'pdf' ? 'المظهر والليلي' : 'الخط والوضع الليلي'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => commitTurn('next')}
              disabled={currentPage >= totalPages - 1}
              className="min-h-[40px] px-3 rounded-xl text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 transition-colors whitespace-nowrap"
            >
              التالية
            </button>
          </div>
        </div>
      </footer>

      {/* READER APPEARANCE & NIGHT MODE BOTTOM SHEET */}
      {showSettingsSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs"
          onClick={() => setShowSettingsSheet(false)}
        >
          <div
            className="w-full max-w-xl rounded-t-3xl bg-[#F6F0E4] dark:bg-[#191613] text-[#241C16] dark:text-[#DFD6C7] border-t border-[#DDD1BC] dark:border-[#2E2924] p-5 pb-8 space-y-5 shadow-2xl max-h-[82vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">مظهر الورق والوضع الليلي</h3>
              <button
                type="button"
                onClick={() => setShowSettingsSheet(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 4 Paper / Night Themes */}
            <div className="grid grid-cols-4 gap-2">
              {(Object.keys(THEME_PALETTES) as ReaderTheme[]).map((key) => {
                const t = THEME_PALETTES[key];
                const active = settings.theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onUpdateSettings({theme: key})}
                    className={`min-h-[60px] rounded-xl p-2 flex flex-col items-center justify-center gap-1.5 border-2 transition-all ${
                      active
                        ? 'border-[#9A5B25] dark:border-[#C98A4B]'
                        : 'border-transparent bg-black/5 dark:bg-white/5'
                    }`}
                  >
                    <span
                      className="h-6 w-6 rounded-full border border-black/15 shadow-xs"
                      style={{backgroundColor: t.swatch}}
                    />
                    <span className="text-[11px] font-medium whitespace-nowrap">{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Warmth (Blue-light Shield) & Brightness Dimmer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl bg-[#EDE4D3] dark:bg-[#221E1A] p-4">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span>دفء الإضاءة الليلية</span>
                  <span className="tabular-nums opacity-75">{settings.warmth}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={settings.warmth}
                  onChange={(e) => onUpdateSettings({warmth: Number(e.target.value)})}
                  className="w-full accent-[#9A5B25]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span>سطوع الصفحة</span>
                  <span className="tabular-nums opacity-75">{settings.brightness}%</span>
                </div>
                <input
                  type="range"
                  min={55}
                  max={100}
                  value={settings.brightness}
                  onChange={(e) => onUpdateSettings({brightness: Number(e.target.value)})}
                  className="w-full accent-[#9A5B25]"
                />
              </div>
            </div>

            {/* Typography Controls (for reflowable books) */}
            {content.kind === 'chapters' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {id: 'amiri', label: 'أميري (كلاسيكي)'},
                      {id: 'cairo', label: 'كايرو (عصري)'},
                      {id: 'lora', label: 'Lora (إنجليزي)'},
                    ] as Array<{id: ReaderFontFamily; label: string}>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onUpdateSettings({fontFamily: f.id})}
                      className={`min-h-[42px] rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                        settings.fontFamily === f.id
                          ? 'bg-[#241C16] dark:bg-[#DFD6C7] text-[#F6F0E4] dark:text-[#141210]'
                          : 'bg-[#EDE4D3] dark:bg-[#221E1A] text-[#5C4E41] dark:text-[#B4A796]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-medium">حجم الخط ({settings.fontSize}px)</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({fontSize: Math.max(15, settings.fontSize - 1)})
                      }
                      className="min-h-[40px] w-12 rounded-xl bg-[#EDE4D3] dark:bg-[#221E1A] font-bold text-sm"
                    >
                      أ-
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({fontSize: Math.min(28, settings.fontSize + 1)})
                      }
                      className="min-h-[40px] w-12 rounded-xl bg-[#EDE4D3] dark:bg-[#221E1A] font-bold text-base"
                    >
                      أ+
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-medium">تباعد الأسطر</span>
                  <div className="flex items-center gap-1.5">
                    {[1.6, 1.9, 2.2].map((lh) => (
                      <button
                        key={lh}
                        type="button"
                        onClick={() => onUpdateSettings({lineHeight: lh})}
                        className={`min-h-[38px] px-3 rounded-lg text-xs tabular-nums ${
                          settings.lineHeight === lh
                            ? 'bg-[#9A5B25] text-white font-bold'
                            : 'bg-[#EDE4D3] dark:bg-[#221E1A]'
                        }`}
                      >
                        {lh}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-medium">هوامش الورقة</span>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        {id: 'compact', label: 'ضيقة'},
                        {id: 'normal', label: 'متوازنة'},
                        {id: 'wide', label: 'واسعة'},
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onUpdateSettings({margin: m.id})}
                        className={`min-h-[38px] px-3 rounded-lg text-xs ${
                          settings.margin === m.id
                            ? 'bg-[#9A5B25] text-white font-bold'
                            : 'bg-[#EDE4D3] dark:bg-[#221E1A]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Flip Style, Paper Sound & Desktop Spread Toggle */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#DDD1BC] dark:border-[#2E2924]">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    flipMode: settings.flipMode === 'realistic' ? 'fade' : 'realistic',
                  })
                }
                className="min-h-[44px] rounded-xl bg-[#EDE4D3] dark:bg-[#221E1A] px-3 text-xs font-medium"
              >
                التقليب: {settings.flipMode === 'realistic' ? 'واقعي 3D' : 'هادئ سريع'}
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({soundEnabled: !settings.soundEnabled})}
                className="min-h-[44px] rounded-xl bg-[#EDE4D3] dark:bg-[#221E1A] px-3 text-xs font-medium"
              >
                صوت الورق: {settings.soundEnabled ? 'مفعّل' : 'صامت'}
              </button>
              {isDesktopWide && content.kind === 'chapters' && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({twoPageOnDesktop: !settings.twoPageOnDesktop})
                  }
                  className="col-span-2 min-h-[44px] rounded-xl bg-[#EDE4D3] dark:bg-[#221E1A] px-3 text-xs font-medium"
                >
                  عرض الشاشة العريضة:{' '}
                  {settings.twoPageOnDesktop ? 'صفحتان متقابلتان ككتاب مفتوح' : 'صفحة واحدة مركّزة'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TABLE OF CONTENTS / BOOKMARKS / HIGHLIGHTS DRAWER */}
      {showDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
          onClick={() => setShowDrawer(null)}
        >
          <div
            className="h-full w-full max-w-sm bg-[#F6F0E4] dark:bg-[#191613] text-[#241C16] dark:text-[#DFD6C7] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-[#DDD1BC] dark:border-[#2E2924]">
              <h3 className="font-bold text-sm">محتويات الكتاب والعلامات</h3>
              <button
                type="button"
                onClick={() => setShowDrawer(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 p-2 bg-[#EDE4D3] dark:bg-[#221E1A]">
              {(
                [
                  {id: 'toc', label: 'الفهرس'},
                  {id: 'bookmarks', label: `العلامات (${bookmarks.length})`},
                  {id: 'highlights', label: `اقتباسات (${highlights.length})`},
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setShowDrawer(tab.id)}
                  className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors ${
                    showDrawer === tab.id
                      ? 'bg-[#F6F0E4] dark:bg-[#312B25] font-bold shadow-xs'
                      : 'opacity-70'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {showDrawer === 'toc' &&
                (content.kind === 'chapters' && pages.length > 0 ? (
                  Array.from(
                    pages.reduce((map, p) => {
                      if (!map.has(p.chapterIndex)) {
                        map.set(p.chapterIndex, {
                          chapterIndex: p.chapterIndex,
                          title: p.chapterTitle,
                          firstPageIndex: p.pageIndex,
                        });
                      }
                      return map;
                    }, new Map<number, {chapterIndex: number; title: string; firstPageIndex: number}>()).values(),
                  ).map((entry) => {
                    const active = pages[currentPage]?.chapterIndex === entry.chapterIndex;
                    return (
                      <button
                        key={entry.chapterIndex}
                        type="button"
                        onClick={() => jumpToChapter(entry.chapterIndex)}
                        className={`w-full text-right rounded-xl px-3.5 py-3 flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-[#9A5B25]/15 text-[#9A5B25] dark:text-[#D59656] font-bold'
                            : 'hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="text-sm truncate">{entry.title}</span>
                        <span className="text-xs opacity-65 tabular-nums shrink-0">
                          ص {entry.firstPageIndex + 1}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <p className="text-xs text-center opacity-70 py-8">
                    استخدم شريط الصفحات السفلي للتنقل السريع بين صفحات مستند PDF ({totalPages} صفحة).
                  </p>
                ))}

              {showDrawer === 'bookmarks' &&
                (bookmarks.length === 0 ? (
                  <p className="text-xs text-center opacity-70 py-8">
                    لم تحفظ أي علامات مرجعية بعد. اضغط على أيقونة العلامة في الشريط العلوي لحفظ الصفحة الحالية.
                  </p>
                ) : (
                  bookmarks.map((bm) => (
                    <button
                      key={bm.id}
                      type="button"
                      onClick={() => jumpToPage(bm.pageIndex)}
                      className="w-full text-right rounded-xl bg-[#EDE4D3]/70 dark:bg-[#221E1A] p-3 space-y-1 hover:bg-[#E4D7C0] dark:hover:bg-[#2B2621] transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs text-[#8F2D2D] dark:text-[#D57373] font-semibold">
                        <span className="truncate">{bm.chapterTitle}</span>
                        <span className="tabular-nums shrink-0 mr-2">صفحة {bm.pageIndex + 1}</span>
                      </div>
                      <p className="text-xs opacity-80 line-clamp-2">{bm.excerpt}</p>
                    </button>
                  ))
                ))}

              {showDrawer === 'highlights' &&
                (highlights.length === 0 ? (
                  <p className="text-xs text-center opacity-70 py-8">
                    لا توجد اقتباسات محفوظة لهذا الكتاب بعد.
                  </p>
                ) : (
                  highlights.map((hl) => (
                    <button
                      key={hl.id}
                      type="button"
                      onClick={() => jumpToPage(hl.pageIndex)}
                      className="w-full text-right rounded-xl bg-[#EDE4D3]/70 dark:bg-[#221E1A] p-3 space-y-1 hover:bg-[#E4D7C0] dark:hover:bg-[#2B2621] transition-colors"
                    >
                      <p dir={book.direction} className="text-xs font-medium leading-relaxed">
                        «{hl.text}»
                      </p>
                      {hl.note && <p className="text-[11px] opacity-70">{hl.note}</p>}
                      <p className="text-[10px] opacity-60 tabular-nums">صفحة {hl.pageIndex + 1}</p>
                    </button>
                  ))
                ))}
            </div>
          </div>
        </div>
      )}

      {/* SAVE QUOTE / HIGHLIGHT MODAL */}
      {showQuoteInput && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setShowQuoteInput(false)}
        >
          <form
            onSubmit={handleSaveQuote}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#F6F0E4] dark:bg-[#191613] text-[#241C16] dark:text-[#DFD6C7] border border-[#DDD1BC] dark:border-[#2E2924] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-[#9A5B25]" />
                <span>حفظ اقتباس من الصفحة {currentPage + 1}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowQuoteInput(false)}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <textarea
              rows={3}
              dir={book.direction}
              value={quoteText}
              onChange={(e) => setQuoteText(e.target.value)}
              placeholder="اكتب أو عدّل نص الاقتباس..."
              className="w-full rounded-xl border border-[#CFC0A8] dark:border-[#3A332C] bg-[#FAF6EE] dark:bg-[#141210] p-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A5B25]/40"
            />

            <input
              type="text"
              value={quoteNote}
              onChange={(e) => setQuoteNote(e.target.value)}
              placeholder="ملاحظة شخصية (اختياري)..."
              className="w-full min-h-[42px] rounded-xl border border-[#CFC0A8] dark:border-[#3A332C] bg-[#FAF6EE] dark:bg-[#141210] px-3 text-sm focus:outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowQuoteInput(false)}
                className="min-h-[40px] px-4 rounded-xl text-xs"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-5 rounded-xl bg-[#9A5B25] text-[#FAF4EA] text-xs font-bold"
              >
                حفظ الاقتباس
              </button>
            </div>
          </form>
        </div>
      )}
      {/* FOCUS MODE TIMER & AMBIENT SOUNDSCAPES SHEET */}
      <FocusAmbientPanel
        open={showFocusSheet}
        onClose={() => setShowFocusSheet(false)}
        palette={palette}
        presetMinutes={focusPresetMins}
        remainingSeconds={focusRemainingSecs}
        timerRunning={focusRunning}
        onSelectPreset={handleSelectFocusPreset}
        onToggleTimer={handleToggleFocusTimer}
        onResetTimer={handleResetFocusTimer}
        ambientSound={ambientSound}
        ambientVolume={ambientVolume}
        onSelectSound={handleSelectAmbientSound}
        onChangeVolume={handleChangeAmbientVolume}
      />
    </div>
  );
}
