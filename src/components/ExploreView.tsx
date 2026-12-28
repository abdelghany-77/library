import {useEffect, useRef, useState} from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Info,
  Loader2,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type {Book, OnlineBookResult} from '../types/book';
import {
  downloadOnlineBook,
  INSTANT_CURATED_BOOKS,
  searchOnlineBooks,
} from '../services/onlineBooks';
import {pickCoverAccent} from '../services/bookParser';
import {saveBook} from '../services/storage';
import {normalizeSearchText} from '../utils/fuzzySearch';
import {BookCoverArt} from './BookCoverArt';

interface ExploreViewProps {
  shelves: string[];
  existingTitles: Set<string>;
  onBookImported: (book: Book, openAfter?: boolean) => void;
  onImportLocalFile: (file: File, shelf: string) => Promise<void>;
  onOpenExistingByTitle: (title: string) => void;
}

const SUGGESTED_QUERIES = [
  {label: 'البخلاء', lang: 'ar' as const},
  {label: 'كليلة ودمنة', lang: 'ar' as const},
  {label: 'النظرات', lang: 'ar' as const},
  {label: 'طوق الحمامة', lang: 'ar' as const},
  {label: 'رسالة الغفران', lang: 'ar' as const},
  {label: 'ألف ليلة وليلة', lang: 'ar' as const},
  {label: 'Dostoevsky', lang: 'en' as const},
  {label: 'Jane Austen', lang: 'en' as const},
];

function filterCurated(lang: 'all' | 'ar' | 'en'): OnlineBookResult[] {
  if (lang === 'all') return INSTANT_CURATED_BOOKS;
  return INSTANT_CURATED_BOOKS.filter((b) => b.language === lang);
}

export function ExploreView({
  shelves,
  existingTitles,
  onBookImported,
  onImportLocalFile,
  onOpenExistingByTitle,
}: ExploreViewProps) {
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<'all' | 'ar' | 'en'>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [targetShelf, setTargetShelf] = useState(shelves[0] || 'أدب وروايات');
  const [results, setResults] = useState<OnlineBookResult[]>(() => INSTANT_CURATED_BOOKS);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [correctedQuery, setCorrectedQuery] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const resetToCurated = (lang: 'all' | 'ar' | 'en' = langFilter) => {
    searchAbortRef.current?.abort();
    setQuery('');
    setHasSearched(false);
    setLoading(false);
    setSearchError(null);
    setSearchNotice(null);
    setCorrectedQuery(null);
    setResults(filterCurated(lang));
  };

  const runSearch = async (
    searchText: string,
    lang: 'all' | 'ar' | 'en',
    onlyVerifiedDigital: boolean,
  ) => {
    searchAbortRef.current?.abort();
    const trimmed = searchText.trim();
    if (!trimmed) {
      setHasSearched(false);
      setLoading(false);
      setSearchError(null);
      setSearchNotice(null);
      setCorrectedQuery(null);
      setResults(filterCurated(lang));
      return;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;

    setHasSearched(true);
    setLoading(true);
    setSearchError(null);
    setSearchNotice(null);
    setCorrectedQuery(null);

    try {
      const response = await searchOnlineBooks(
        trimmed,
        lang,
        onlyVerifiedDigital,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setResults(response.results);
      if (response.correctedQuery) {
        setCorrectedQuery(response.correctedQuery);
      }
      if (response.notice) {
        setSearchNotice(response.notice);
      }
      if (response.results.length === 0) {
        setSearchError(
          'لم نجد نتائج مطابقة في المكتبات المفتوحة حالياً. جرّب كتابة اسم المؤلف أو كلمة مفتاحية أخرى.',
        );
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
      setSearchError(err instanceof Error ? err.message : 'تعذر البحث أونلاين حالياً.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, langFilter, verifiedOnly);
  };

  const handleDownload = async (item: OnlineBookResult) => {
    setDownloadingId(item.id);
    setActionError(null);
    try {
      const {book, content, quality} = await downloadOnlineBook(item, targetShelf, results);
      await saveBook(book, content);
      onBookImported(book, false);
      if (quality === 'upgraded') {
        setToastMsg(
          `تم استبدال النسخة التالفة تلقائياً وحفظ «${book.title}» بنسخة سليمة خالية من تقطّع الحروف.`,
        );
      } else if (quality === 'broken_font') {
        setToastMsg(
          `تم حفظ «${book.title}» — تنبيه: ملف PDF الأصلي من المصدر به تقطّع بسيط في بعض الحروف؛ ننصح باختيار نسخة مكتوب عليها «نسخة سليمة» إن وُجدت.`,
        );
      } else if (quality === 'ocr') {
        setToastMsg(
          `تم حفظ «${book.title}» — تنبيه: لم تتوفر سوى نسخة تحويل آلي لهذا الكتاب وقد تحتوي على أخطاء طباعية.`,
        );
      } else {
        setToastMsg(`تم حفظ «${book.title}» بنسخة أصلية واضحة للقراءة بدون إنترنت.`);
      }
      setTimeout(() => setToastMsg(null), 5500);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'تعذر تحميل هذا الكتاب، جرّب نسخة أخرى.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setImportingFile(true);
    setActionError(null);
    try {
      await onImportLocalFile(file, targetShelf);
      setToastMsg(`تم استيراد «${file.name}» بنجاح إلى رف ${targetShelf}.`);
      setTimeout(() => setToastMsg(null), 3500);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر قراءة الملف المختار.');
    } finally {
      setImportingFile(false);
    }
  };

  return (
    <div className="space-y-7 pb-6">
      {/* Editorial Section Header */}
      <div className="space-y-1.5">
        <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
          استكشاف الكتب واستيرادها
        </h1>
        <p className="text-sm text-[var(--ink-muted)] max-w-2xl leading-relaxed">
          نعرض الكتب الرقمية الموثّقة أولاً بنص عربي سليم وتصميم الورق الكلاسيكي، مع إمكانية إضافة ملفاتك الخاصة من الهاتف.
        </p>
      </div>

      {/* Inline Feedback Banners */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up rounded-2xl bg-[var(--status-verified-soft)] border border-[var(--status-verified)]/30 px-4 py-3 text-sm font-medium text-[var(--status-verified)] flex items-center gap-2.5"
        >
          <Check className="h-4 w-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="animate-fade-up rounded-2xl bg-[var(--status-danger-soft)] border border-[var(--status-danger)]/30 px-4 py-3 text-sm font-medium text-[var(--status-danger)]"
        >
          {actionError}
        </div>
      )}

      {/* Search Stage */}
      <section aria-label="البحث عن الكتب" className="surface-card rounded-3xl p-4 sm:p-5 space-y-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <label htmlFor="explore-search-input" className="sr-only">
                ابحث باسم الكتاب أو المؤلف
              </label>
              <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-muted)]" />
              <input
                id="explore-search-input"
                type="search"
                value={query}
                onChange={(e) => {
                  const next = e.target.value;
                  setQuery(next);
                  if (!next.trim() && hasSearched) {
                    resetToCurated(langFilter);
                  }
                }}
                placeholder="اكتب اسم الكتاب أو المؤلف (مثلاً: البخلاء، ابن خلدون، Sherlock)..."
                className="w-full min-h-[48px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-canvas)] pr-10 pl-10 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => resetToCurated(langFilter)}
                  aria-label="مسح عبارة البحث"
                  className="absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="min-h-[48px] px-7 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] text-sm font-bold transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'جارٍ البحث...' : 'بحث'}
            </button>
          </div>

          {/* Filter Row: Language Segmented Control + Verified Digital Toggle Switch */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div
              role="group"
              aria-label="تصفية حسب اللغة"
              className="flex items-center rounded-xl bg-[var(--surface-subtle)] p-1 border border-[var(--border-hairline)]"
            >
              {(
                [
                  {id: 'all', label: 'الكل'},
                  {id: 'ar', label: 'عربي'},
                  {id: 'en', label: 'English'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={langFilter === opt.id}
                  onClick={() => {
                    setLangFilter(opt.id);
                    void runSearch(query, opt.id, verifiedOnly);
                  }}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    langFilter === opt.id
                      ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={verifiedOnly}
              onClick={() => {
                const next = !verifiedOnly;
                setVerifiedOnly(next);
                if (query.trim()) {
                  void runSearch(query, langFilter, next);
                }
              }}
              className="min-h-[44px] px-3 rounded-xl hover:bg-[var(--surface-subtle)] inline-flex items-center gap-2.5 text-xs font-semibold text-[var(--ink-secondary)] transition-colors cursor-pointer"
              title="حصر النتائج على الكتب النصية الرقمية الموثّقة بدون نسخ مصوّرة"
            >
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  verifiedOnly ? 'bg-[var(--status-verified)]' : 'bg-[var(--border-strong)]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                    verifiedOnly ? '-translate-x-4.5' : '-translate-x-1'
                  }`}
                />
              </span>
              <span>نص رقمي موثّق فقط</span>
            </button>
          </div>
        </form>

        {/* Quick Editorial Suggestions */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-2 border-t border-[var(--border-hairline)]">
          <span className="text-xs font-medium text-[var(--ink-muted)] shrink-0">اقتراحات سريعة:</span>
          {SUGGESTED_QUERIES.map((sq) => (
            <button
              key={sq.label}
              type="button"
              onClick={() => {
                setQuery(sq.label);
                setLangFilter(sq.lang);
                void runSearch(sq.label, sq.lang, verifiedOnly);
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {sq.label}
            </button>
          ))}
        </div>
      </section>

      {/* Search Feedback */}
      {(correctedQuery || searchNotice) && !loading && (
        <div className="surface-subtle rounded-2xl px-4 py-3 text-xs text-[var(--ink-secondary)] flex items-start gap-2.5">
          <Info className="h-4 w-4 shrink-0 text-[var(--accent-primary)] mt-0.5" />
          <div className="space-y-0.5 leading-relaxed">
            {correctedQuery && (
              <p>
                تم فهم وتصحيح البحث تلقائياً إلى:{' '}
                <strong className="font-bold text-[var(--ink-primary)]">«{correctedQuery}»</strong>
              </p>
            )}
            {searchNotice && <p>{searchNotice}</p>}
          </div>
        </div>
      )}

      {searchError && !loading && (
        <div
          role="alert"
          className="rounded-2xl bg-[var(--status-danger-soft)] border border-[var(--status-danger)]/30 px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {searchError}
        </div>
      )}

      {/* Results Header */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-[var(--ink-secondary)] tabular-nums">
          {hasSearched ? `نتائج البحث (${results.length})` : 'مختارات رقمية موثّقة جاهزة للقراءة الفورية'}
        </h2>
        {hasSearched && (
          <button
            type="button"
            onClick={() => resetToCurated(langFilter)}
            className="min-h-[36px] px-2 text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            العودة للمختارات الفورية
          </button>
        )}
      </div>

      {/* Zero-CLS Skeleton Grid While Loading OR Results Grid */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="جارٍ البحث عن الكتب"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {Array.from({length: 6}).map((_, i) => (
            <div
              key={i}
              className="surface-card flex gap-4 rounded-2xl p-4 animate-pulse"
            >
              <div className="w-20 aspect-[3/4] shrink-0 rounded-sm bg-[var(--surface-subtle)]" />
              <div className="flex-1 flex flex-col justify-between py-0.5">
                <div className="space-y-2">
                  <div className="h-4 w-4/5 rounded bg-[var(--surface-subtle)]" />
                  <div className="h-3 w-3/5 rounded bg-[var(--surface-subtle)]" />
                  <div className="h-3 w-2/3 rounded bg-[var(--surface-subtle)]" />
                </div>
                <div className="h-10 w-full rounded-xl bg-[var(--surface-subtle)]" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {results.map((item) => {
            const normalizedTitle = normalizeSearchText(item.title);
            const alreadySaved =
              existingTitles.has(normalizedTitle) ||
              existingTitles.has(item.title.toLowerCase().trim());
            const isDownloading = downloadingId === item.id;
            const isAr = item.language === 'ar';
            const isVerified = item.source === 'wikisource' || Boolean(item.isVerifiedDigital);
            const isCleanEdition =
              !isVerified &&
              item.source === 'archive' &&
              /(نسخة\s*(?:سليمة|أصلية|منسقة|مدققة|منقحة|مصححة|واضحة)|طبعة\s*(?:أصلية|منقحة|مصححة)|مؤسسة\s*هنداوي|هنداوي)/i.test(
                `${item.title} ${item.author}`,
              );
            const formatLabel = isVerified
              ? 'نص رقمي موثّق'
              : isCleanEdition
                ? 'نسخة سليمة PDF'
                : item.downloadFormat === 'epub'
                  ? 'EPUB'
                  : item.downloadFormat === 'pdf'
                    ? 'نسخة PDF'
                    : 'نصي';
            const sourceLabel =
              item.source === 'wikisource'
                ? 'ويكي مصدر'
                : item.source === 'gutendex'
                  ? 'Project Gutenberg'
                  : 'Internet Archive';

            return (
              <article
                key={item.id}
                className="surface-card-interactive group flex gap-4 rounded-2xl p-4"
              >
                <div className="w-20 shrink-0">
                  <BookCoverArt
                    title={item.title}
                    author={item.author}
                    coverUrl={item.coverUrl}
                    accent={pickCoverAccent(item.title)}
                    language={isAr ? 'ar' : 'en'}
                    showTitleOverlay={false}
                  />
                </div>

                <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <h3
                      dir={isAr ? 'rtl' : 'ltr'}
                      className={`${
                        isAr ? 'font-arabic-book text-base' : 'font-english-book text-sm'
                      } font-bold text-[var(--ink-primary)] line-clamp-2 leading-snug`}
                    >
                      {item.title}
                    </h3>
                    <p className="text-xs text-[var(--ink-secondary)] truncate">{item.author}</p>
                    <p className="text-[11px] text-[var(--ink-muted)] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      {isVerified || isCleanEdition ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--status-verified)]">
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                          <span>{formatLabel}</span>
                        </span>
                      ) : (
                        <span>{formatLabel}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{sourceLabel}</span>
                      {item.year && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.year}</span>
                        </>
                      )}
                    </p>
                  </div>

                  {alreadySaved ? (
                    <button
                      type="button"
                      onClick={() => onOpenExistingByTitle(item.title)}
                      className="min-h-[42px] w-full rounded-xl bg-[var(--status-verified-soft)] text-[var(--status-verified)] text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>موجود في مكتبتك — افتحه</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(downloadingId)}
                      onClick={() => void handleDownload(item)}
                      className="min-h-[42px] w-full rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-on)] text-[var(--ink-primary)] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {isDownloading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>جارٍ التحميل والحفظ...</span>
                        </>
                      ) : (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          <span>تحميل وإضافة للمكتبة</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Quiet Archival Local Import Band (Supports Drag & Drop + Mobile File Picker) */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) void handleFileChange(dropped);
        }}
        className={`rounded-3xl border border-dashed p-5 sm:p-6 transition-colors ${
          dragActive
            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
            : 'border-[var(--border-strong)] bg-[var(--surface-subtle)]/75'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[var(--ink-primary)] flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
              <span>استيراد كتاب من الهاتف أو الحاسوب</span>
              <span dir="ltr" className="text-xs font-semibold text-[var(--ink-muted)]">
                (EPUB · PDF · TXT)
              </span>
            </h2>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              اسحب الملف هنا أو اختره من جهازك ليُحفظ بالكامل بدون إنترنت مع تتبع الصفحة الأخيرة وتقليب الصفحات الواقعي.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={targetShelf}
              onChange={(e) => setTargetShelf(e.target.value)}
              aria-label="اختر الرف"
              className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink-primary)] cursor-pointer"
            >
              {shelves.map((s) => (
                <option key={s} value={s}>
                  رف: {s}
                </option>
              ))}
            </select>

            <label className="min-h-[44px] px-5 rounded-xl bg-[var(--ink-primary)] hover:opacity-92 text-[var(--surface-canvas)] text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-opacity whitespace-nowrap">
              {importingFile ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>{importingFile ? 'جارٍ التجهيز...' : 'اختر ملفاً من جهازك'}</span>
              <input
                type="file"
                accept=".epub,.pdf,.txt,.md"
                disabled={importingFile}
                className="hidden"
                onChange={(e) => {
                  void handleFileChange(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>
      </section>
    </div>
  );
}
