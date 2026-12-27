import {useEffect, useRef, useState} from 'react';
import {
  BookOpen,
  Check,
  Download,
  FileText,
  Info,
  Loader2,
  Search,
  Upload,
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
  {label: 'في قلبي أنثى عبرية', lang: 'ar' as const},
  {label: 'ألف ليلة وليلة', lang: 'ar' as const},
  {label: 'ابن خلدون', lang: 'ar' as const},
  {label: 'جبران خليل جبران', lang: 'ar' as const},
  {label: 'الجاحظ', lang: 'ar' as const},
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
  const [epubOnly, setEpubOnly] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [targetShelf, setTargetShelf] = useState(shelves[0] || 'أدب وروايات');
  const [results, setResults] = useState<OnlineBookResult[]>(() => INSTANT_CURATED_BOOKS);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [correctedQuery, setCorrectedQuery] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const runSearch = async (
    searchText: string,
    lang: 'all' | 'ar' | 'en',
    onlyCleanEpub: boolean,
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
      const response = await searchOnlineBooks(trimmed, lang, onlyCleanEpub, controller.signal);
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
    void runSearch(query, langFilter, epubOnly);
  };

  const handleDownload = async (item: OnlineBookResult) => {
    setDownloadingId(item.id);
    setActionError(null);
    try {
      const {book, content} = await downloadOnlineBook(item, targetShelf);
      await saveBook(book, content);
      onBookImported(book, false);
      setToastMsg(`تم حفظ «${book.title}» في مكتبتك للقراءة بدون إنترنت.`);
      setTimeout(() => setToastMsg(null), 3500);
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
    <div className="space-y-6 pb-6">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[#241C16] dark:text-[#F4ECE0]">
          ابحث عن كتابك أو استورده
        </h1>
        <p className="text-sm text-[#6C5D4E] dark:text-[#9E9282]">
          ابحث بالاسم أو المؤلف حتى لو كانت الكلمة ناقصة أو بها خطأ إملائي — أو أضف ملفاتك مباشرة من هاتفك.
        </p>
      </div>

      {/* Action Feedback Banners (Download / Local Import) */}
      {toastMsg && (
        <div className="rounded-xl bg-[#2B4B34]/12 dark:bg-[#3A6B49]/25 border border-[#2B4B34]/30 px-4 py-3 text-sm font-medium text-[#1E3B26] dark:text-[#AEE2BC] flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {actionError && (
        <div className="rounded-xl bg-[#8F2D2D]/10 dark:bg-[#8F2D2D]/20 border border-[#8F2D2D]/30 px-4 py-3 text-sm text-[#7A2020] dark:text-[#E89B9B]">
          {actionError}
        </div>
      )}

      {/* Online Search Bar & Smart Filters (Primary Action First) */}
      <section className="space-y-3.5">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8B7B69]" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                const next = e.target.value;
                setQuery(next);
                if (!next.trim() && hasSearched) {
                  setHasSearched(false);
                  setSearchError(null);
                  setSearchNotice(null);
                  setCorrectedQuery(null);
                  setResults(filterCurated(langFilter));
                }
              }}
              placeholder="اكتب اسم الكتاب أو المؤلف (مثلاً: في قلبي أنثى عبرية، ابن خلدون، Sherlock)..."
              className="w-full min-h-[48px] rounded-xl border border-[#CFC0A8] dark:border-[#3A332C] bg-[#FAF6EE] dark:bg-[#1B1815] pr-10 pl-4 text-sm text-[#241C16] dark:text-[#EFE7DA] placeholder:text-[#9A8B7A] focus:outline-none focus:ring-2 focus:ring-[#9A5B25]/40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl bg-[#EDE4D3] dark:bg-[#1E1B18] p-1 border border-[#DDD1BC] dark:border-[#2E2924]">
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
                  onClick={() => {
                    setLangFilter(opt.id);
                    void runSearch(query, opt.id, epubOnly);
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    langFilter === opt.id
                      ? 'bg-[#F6F0E4] dark:bg-[#312B25] text-[#241C16] dark:text-[#F4ECE0] shadow-xs'
                      : 'text-[#6C5D4E] dark:text-[#9E9282]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={epubOnly}
              onClick={() => {
                const next = !epubOnly;
                setEpubOnly(next);
                if (query.trim()) {
                  void runSearch(query, langFilter, next);
                }
              }}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                epubOnly
                  ? 'border-[#9A5B25] dark:border-[#C98A4B] bg-[#9A5B25]/12 dark:bg-[#C98A4B]/18 text-[#7C4517] dark:text-[#E7B67E]'
                  : 'border-[#CFC0A8] dark:border-[#3A332C] bg-[#FAF6EE] dark:bg-[#1B1815] text-[#6C5D4E] dark:text-[#9E9282]'
              }`}
              title="حصر النتائج على الكتب الرقمية بصيغة EPUB فقط"
            >
              <Check className={`h-3.5 w-3.5 transition-opacity ${epubOnly ? 'opacity-100' : 'opacity-25'}`} />
              <span>EPUB فقط</span>
            </button>

            <button
              type="submit"
              disabled={loading}
              className="min-h-[48px] px-6 rounded-xl bg-[#9A5B25] hover:bg-[#824B1D] dark:bg-[#C98A4B] dark:hover:bg-[#B87A3E] text-[#FAF4EA] dark:text-[#141210] text-sm font-bold transition-colors whitespace-nowrap"
            >
              بحث
            </button>
          </div>
        </form>

        {/* Quick Search Chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <span className="text-xs text-[#7D6D5B] dark:text-[#9E9282] shrink-0">اقتراحات سريعة:</span>
          {SUGGESTED_QUERIES.map((sq) => (
            <button
              key={sq.label}
              type="button"
              onClick={() => {
                setQuery(sq.label);
                setLangFilter(sq.lang);
                void runSearch(sq.label, sq.lang, epubOnly);
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[#EDE4D3] dark:bg-[#1E1B18] hover:bg-[#E2D5BE] dark:hover:bg-[#2A2520] text-xs text-[#4A3E33] dark:text-[#CFC4B4] whitespace-nowrap shrink-0 transition-colors"
            >
              {sq.label}
            </button>
          ))}
        </div>
      </section>

      {/* Search Feedback (Right next to the results where user is looking!) */}
      {(correctedQuery || searchNotice) && !loading && (
        <div className="rounded-xl bg-[#EDE4D3]/80 dark:bg-[#1E1B18] border border-[#DDD1BC] dark:border-[#2E2924] px-4 py-2.5 text-xs text-[#4A3E33] dark:text-[#CFC4B4] flex items-start gap-2">
          <Info className="h-4 w-4 shrink-0 text-[#9A5B25] dark:text-[#D59656] mt-0.5" />
          <div className="space-y-0.5">
            {correctedQuery && (
              <p>
                تم فهم وتصحيح البحث تلقائياً إلى:{' '}
                <strong className="font-bold text-[#241C16] dark:text-[#F4ECE0]">
                  «{correctedQuery}»
                </strong>
              </p>
            )}
            {searchNotice && <p>{searchNotice}</p>}
          </div>
        </div>
      )}

      {searchError && !loading && (
        <div className="rounded-xl bg-[#8F2D2D]/10 dark:bg-[#8F2D2D]/20 border border-[#8F2D2D]/30 px-4 py-3 text-sm text-[#7A2020] dark:text-[#E89B9B]">
          {searchError}
        </div>
      )}

      {/* Section Title */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-[#4A3E33] dark:text-[#CFC4B4]">
          {hasSearched ? `نتائج البحث (${results.length})` : 'مختارات جاهزة للتحميل الفوري (EPUB)'}
        </h2>
        {hasSearched && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setHasSearched(false);
              setSearchError(null);
              setSearchNotice(null);
              setCorrectedQuery(null);
              setResults(filterCurated(langFilter));
            }}
            className="text-xs font-medium text-[#9A5B25] dark:text-[#D59656] hover:underline"
          >
            العودة للمختارات الفورية
          </button>
        )}
      </div>

      {/* Search Results Grid */}
      {loading ? (
        <div className="py-14 flex flex-col items-center justify-center gap-3 text-[#7D6D5B] dark:text-[#9E9282]">
          <Loader2 className="h-7 w-7 animate-spin text-[#9A5B25] dark:text-[#C98A4B]" />
          <p className="text-sm">جارٍ البحث الذكي في المكتبات العالمية المفتوحة...</p>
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
            const formatLabel =
              item.downloadFormat === 'epub'
                ? 'EPUB'
                : item.downloadFormat === 'pdf'
                  ? 'PDF'
                  : 'TXT';

            return (
              <div
                key={item.id}
                className="flex gap-4 rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-4"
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
                  <div className="space-y-1">
                    <h3
                      dir={isAr ? 'rtl' : 'ltr'}
                      className={`${
                        isAr ? 'font-arabic-book text-base' : 'font-english-book text-sm'
                      } font-bold text-[#241C16] dark:text-[#F4ECE0] line-clamp-2 leading-snug`}
                    >
                      {item.title}
                    </h3>
                    <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282] truncate">
                      {item.author}
                    </p>
                    <p className="text-[11px] text-[#8B7B69] dark:text-[#84786A] tabular-nums">
                      {isAr ? 'العربية' : 'English'} · {formatLabel} ·{' '}
                      {item.source === 'archive' ? 'Internet Archive' : 'Project Gutenberg'}
                      {item.year ? ` · ${item.year}` : ''}
                    </p>
                  </div>

                  {alreadySaved ? (
                    <button
                      type="button"
                      onClick={() => onOpenExistingByTitle(item.title)}
                      className="min-h-[40px] w-full rounded-xl bg-[#2B4B34]/12 dark:bg-[#3A6B49]/25 text-[#1E3B26] dark:text-[#AEE2BC] text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>موجود في مكتبتك — افتحه</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(downloadingId)}
                      onClick={() => void handleDownload(item)}
                      className="min-h-[40px] w-full rounded-xl bg-[#EDE4D3] hover:bg-[#9A5B25] hover:text-[#FAF4EA] dark:bg-[#27221D] dark:hover:bg-[#C98A4B] dark:hover:text-[#141210] text-[#241C16] dark:text-[#DFD6C7] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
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
              </div>
            );
          })}
        </div>
      )}

      {/* Local Import Card (Fixed RTL BiDi parentheses & clean layout) */}
      <section className="rounded-2xl bg-[#EDE4D3] dark:bg-[#1E1B18] border border-[#DDD1BC] dark:border-[#2E2924] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#241C16] dark:text-[#F4ECE0] flex flex-wrap items-center gap-1.5">
              <FileText className="h-4 w-4 text-[#9A5B25] dark:text-[#D59656] shrink-0" />
              <span>استيراد كتاب من الهاتف</span>
              <span
                dir="ltr"
                className="text-xs font-semibold text-[#6C5D4E] dark:text-[#A99C8B]"
              >
                (EPUB · PDF · TXT)
              </span>
            </h2>
            <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282]">
              يُفك ضغط الكتاب محلياً ويُحفظ داخل جهازك بالكامل مع تتبع الصفحة الأخيرة وتقليب الصفحات الواقعي.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={targetShelf}
              onChange={(e) => setTargetShelf(e.target.value)}
              aria-label="اختر الرف"
              className="min-h-[44px] rounded-xl border border-[#CFC0A8] dark:border-[#3A332C] bg-[#FAF6EE] dark:bg-[#141210] px-3 text-xs font-medium text-[#241C16] dark:text-[#DFD6C7]"
            >
              {shelves.map((s) => (
                <option key={s} value={s}>
                  رف: {s}
                </option>
              ))}
            </select>

            <label className="min-h-[44px] px-5 rounded-xl bg-[#241C16] hover:bg-[#382C23] dark:bg-[#DFD6C7] dark:hover:bg-[#EFE7DA] text-[#F6F0E4] dark:text-[#141210] text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap">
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
