import {lazy, Suspense, useMemo, useState} from 'react';
import {
  ArrowUpDown,
  BookOpen,
  Box,
  FolderPlus,
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import type {Book, BookStatus} from '../types/book';
import {estimateRemainingMinutes} from '../services/pagination';
import {matchesLibrarySearch} from '../utils/fuzzySearch';
import {BookCoverArt} from './BookCoverArt';

const Library3DView = lazy(() =>
  import('./Library3DView').then((m) => ({default: m.Library3DView})),
);

interface LibraryViewProps {
  books: Book[];
  shelves: string[];
  nightMode: boolean;
  onOpenBook: (book: Book) => void;
  onSelectBookDetails: (book: Book) => void;
  onAddShelf: (name: string) => void;
  onGoExplore: () => void;
  onQuickImportFile: (file: File) => void;
}

type StatusFilter = 'all' | BookStatus;
type SortMode = 'recent' | 'progress' | 'added' | 'title';

export function LibraryView({
  books,
  shelves,
  nightMode,
  onOpenBook,
  onSelectBookDetails,
  onAddShelf,
  onGoExplore,
  onQuickImportFile,
}: LibraryViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedShelf, setSelectedShelf] = useState<string>('all');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'3d' | 'shelf' | 'list'>('3d');
  const [addingShelf, setAddingShelf] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');

  // Currently reading books ordered by most recently opened
  const activeReadingBooks = useMemo(() => {
    return books
      .filter((b) => b.status === 'reading' || (b.lastReadAt && b.progressPercent > 0 && b.progressPercent < 100))
      .sort((a, b) => (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt));
  }, [books]);

  const resumeBook = activeReadingBooks[0] || books[0] || null;
  const secondaryActiveBooks = activeReadingBooks.slice(1, 4);

  const counts = useMemo(() => {
    return {
      all: books.length,
      reading: books.filter((b) => b.status === 'reading').length,
      want: books.filter((b) => b.status === 'want').length,
      finished: books.filter((b) => b.status === 'finished').length,
    };
  }, [books]);

  const shelfCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of books) {
      map.set(b.shelf, (map.get(b.shelf) || 0) + 1);
    }
    return map;
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = searchTerm.trim();
    const list = books.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (selectedShelf !== 'all' && b.shelf !== selectedShelf) return false;
      if (q && !matchesLibrarySearch(q, b.title, b.author, b.shelf)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'progress') return b.progressPercent - a.progressPercent;
      if (sortMode === 'added') return b.addedAt - a.addedAt;
      if (sortMode === 'title') return a.title.localeCompare(b.title, 'ar');
      return (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt);
    });
  }, [books, statusFilter, selectedShelf, searchTerm, sortMode]);

  // Group books into wooden shelf rows
  const shelfRows = useMemo(() => {
    const perRow = 4;
    const rows: Book[][] = [];
    for (let i = 0; i < filteredBooks.length; i += perRow) {
      rows.push(filteredBooks.slice(i, i + perRow));
    }
    return rows;
  }, [filteredBooks]);

  const handleCreateShelf = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newShelfName.trim();
    if (!cleaned) return;
    onAddShelf(cleaned);
    setSelectedShelf(cleaned);
    setNewShelfName('');
    setAddingShelf(false);
  };

  return (
    <div className="space-y-8 pb-6">
      {/* FOCAL ANCHOR: Continue Reading Hero Card + Secondary Active Books */}
      {resumeBook && (
        <section aria-label="متابعة القراءة" className="space-y-3">
          <div className="rounded-2xl bg-[#EDE4D3] dark:bg-[#1E1B18] border border-[#DDD1BC] dark:border-[#2E2924] p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-7">
              {/* Clickable Physical Cover */}
              <button
                type="button"
                onClick={() => onOpenBook(resumeBook)}
                className="group mx-auto sm:mx-0 w-32 sm:w-36 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A5B25] rounded-sm"
              >
                <BookCoverArt
                  title={resumeBook.title}
                  author={resumeBook.author}
                  coverUrl={resumeBook.coverUrl}
                  accent={resumeBook.coverAccent}
                  language={resumeBook.language}
                  hasBookmark={resumeBook.bookmarks.length > 0}
                  progressPercent={resumeBook.progressPercent}
                />
              </button>

              {/* Resume Metadata & Exact Page Progress */}
              <div className="flex-1 min-w-0 space-y-4 text-center sm:text-right">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[#9A5B25] dark:text-[#D59656]">
                    {resumeBook.currentPage > 0 ? 'متابعة من آخر صفحة وصلت إليها' : 'جاهز لبدء القراءة'}
                  </p>
                  <h2
                    dir={resumeBook.direction}
                    className={`${
                      resumeBook.language === 'ar'
                        ? 'font-arabic-book text-2xl sm:text-3xl'
                        : 'font-english-book text-xl sm:text-2xl'
                    } font-bold text-[#241C16] dark:text-[#F4ECE0] leading-tight text-balance`}
                  >
                    {resumeBook.title}
                  </h2>
                  <p className="text-sm text-[#6C5D4E] dark:text-[#A99C8B]">
                    {resumeBook.author}
                    {resumeBook.currentChapterTitle ? ` · ${resumeBook.currentChapterTitle}` : ''}
                  </p>
                </div>

                {/* Progress Bar + Exact Page Numbers */}
                <div className="space-y-2 max-w-xl mx-auto sm:mx-0">
                  <div className="flex items-center justify-between text-xs text-[#6C5D4E] dark:text-[#A99C8B] tabular-nums">
                    <span>
                      الصفحة {Math.min(resumeBook.totalPages, resumeBook.currentPage + 1)} من{' '}
                      {resumeBook.totalPages}
                    </span>
                    <span>
                      {resumeBook.progressPercent}% ·{' '}
                      {resumeBook.progressPercent >= 100
                        ? 'مكتمل'
                        : `متبقي ~${estimateRemainingMinutes(
                            resumeBook.currentPage,
                            resumeBook.totalPages,
                          )} دقيقة`}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#D9CCB6] dark:bg-[#312B25]">
                    <div
                      className="h-full rounded-full bg-[#9A5B25] dark:bg-[#C98A4B] transition-all duration-300"
                      style={{width: `${Math.max(3, resumeBook.progressPercent)}%`}}
                    />
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenBook(resumeBook)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#9A5B25] hover:bg-[#824B1D] dark:bg-[#C98A4B] dark:hover:bg-[#B87A3E] text-[#FAF4EA] dark:text-[#141210] text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>
                      {resumeBook.currentPage > 0
                        ? `أكمل من الصفحة ${Math.min(resumeBook.totalPages, resumeBook.currentPage + 1)}`
                        : 'افتح الكتاب'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectBookDetails(resumeBook)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#CFC0A8] dark:border-[#3A332C] text-sm font-medium text-[#4A3E33] dark:text-[#CFC4B4] hover:bg-black/5 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
                  >
                    التفاصيل والعلامات
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Multi-Book Quick Resume Strip when reading more than one book */}
          {secondaryActiveBooks.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {secondaryActiveBooks.map((b) => {
                const pageNum = Math.min(b.totalPages, b.currentPage + 1);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onOpenBook(b)}
                    className="flex items-center gap-3 rounded-xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] hover:border-[#9A5B25]/50 p-3 text-right transition-colors"
                  >
                    <div className="w-10 shrink-0">
                      <BookCoverArt
                        title={b.title}
                        author={b.author}
                        coverUrl={b.coverUrl}
                        accent={b.coverAccent}
                        language={b.language}
                        showTitleOverlay={false}
                        progressPercent={b.progressPercent}
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p
                        dir={b.direction}
                        className="text-xs font-bold text-[#241C16] dark:text-[#EFE7DA] truncate"
                      >
                        {b.title}
                      </p>
                      <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282] tabular-nums">
                        صفحة {pageNum} من {b.totalPages} · {b.progressPercent}%
                      </p>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[#DFD2BC] dark:bg-[#302A24]">
                        <div
                          className="h-full rounded-full bg-[#9A5B25] dark:bg-[#C98A4B]"
                          style={{width: `${Math.max(4, b.progressPercent)}%`}}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* LIBRARY ORGANIZATION TOOLBAR */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-arabic-book text-2xl font-bold text-[#241C16] dark:text-[#F4ECE0]">
              مكتبتي الشخصية
            </h1>
            <p className="text-xs text-[#7D6D5B] dark:text-[#9E9282] tabular-nums mt-0.5">
              {counts.all} كتاب محفوظ محلياً · {counts.reading} قيد القراءة · {counts.finished} مكتمل
            </p>
          </div>

          {/* Search + Sort + View Toggle + Quick Import */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[170px] sm:w-52">
              <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8B7B69]" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث في مكتبتك..."
                className="w-full min-h-[44px] rounded-xl border border-[#DDD1BC] dark:border-[#2E2924] bg-[#FAF6EE] dark:bg-[#1B1815] pr-9 pl-3 text-sm text-[#241C16] dark:text-[#DFD6C7] placeholder:text-[#9A8B7A] focus:outline-none focus:ring-2 focus:ring-[#9A5B25]/35"
              />
            </div>

            <div className="relative flex items-center">
              <ArrowUpDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#7D6D5B]" />
              <select
                aria-label="ترتيب الكتب"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="min-h-[44px] rounded-xl border border-[#DDD1BC] dark:border-[#2E2924] bg-[#FAF6EE] dark:bg-[#1B1815] pr-8 pl-3 text-xs font-medium text-[#3D3127] dark:text-[#DFD6C7] focus:outline-none"
              >
                <option value="recent">الأحدث قراءة</option>
                <option value="progress">الأعلى تقدماً</option>
                <option value="added">المضاف حديثاً</option>
                <option value="title">أبجدياً</option>
              </select>
            </div>

            <div className="flex items-center rounded-xl bg-[#EDE4D3] dark:bg-[#1E1B18] p-1 border border-[#DDD1BC] dark:border-[#2E2924]">
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                aria-label="عرض المكتبة ثلاثية الأبعاد"
                title="مكتبة 3D"
                className={`min-h-[36px] px-2.5 flex items-center justify-center gap-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  viewMode === '3d'
                    ? 'bg-[#F6F0E4] dark:bg-[#312B25] text-[#9A5B25] dark:text-[#D59656] shadow-xs'
                    : 'text-[#7D6D5B] dark:text-[#9E9282]'
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                <span>3D</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('shelf')}
                aria-label="عرض الأرفف الخشبية"
                title="الأرفف"
                className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors ${
                  viewMode === 'shelf'
                    ? 'bg-[#F6F0E4] dark:bg-[#312B25] text-[#9A5B25] dark:text-[#D59656] shadow-xs'
                    : 'text-[#7D6D5B] dark:text-[#9E9282]'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="عرض القائمة"
                title="القائمة"
                className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors ${
                  viewMode === 'list'
                    ? 'bg-[#F6F0E4] dark:bg-[#312B25] text-[#9A5B25] dark:text-[#D59656] shadow-xs'
                    : 'text-[#7D6D5B] dark:text-[#9E9282]'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>

            <label
              title="استيراد EPUB أو PDF من جهازك"
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[#DDD1BC] dark:border-[#2E2924] bg-[#EDE4D3] dark:bg-[#1E1B18] hover:bg-[#E4D7C1] dark:hover:bg-[#292420] text-[#3D3127] dark:text-[#DFD6C7] flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
            >
              <Upload className="h-4 w-4" />
              <span className="hidden md:inline text-xs font-medium whitespace-nowrap">استيراد</span>
              <input
                type="file"
                accept=".epub,.pdf,.txt,.md"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onQuickImportFile(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {/* Status Segmented Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {(
            [
              {id: 'all', label: `الكل (${counts.all})`},
              {id: 'reading', label: `أقرأه حالياً (${counts.reading})`},
              {id: 'want', label: `قائمة القراءة (${counts.want})`},
              {id: 'finished', label: `مكتمل (${counts.finished})`},
            ] as Array<{id: StatusFilter; label: string}>
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-[#241C16] dark:bg-[#DFD6C7] text-[#F6F0E4] dark:text-[#141210]'
                    : 'bg-[#EDE4D3] dark:bg-[#1E1B18] text-[#5E5042] dark:text-[#A99C8B] hover:bg-[#E3D6C0] dark:hover:bg-[#292420]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Custom Shelves Rail with Exact Counts */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-0.5">
          <button
            type="button"
            onClick={() => setSelectedShelf('all')}
            className={`min-h-[36px] px-3 py-1 text-xs transition-colors whitespace-nowrap shrink-0 border-b-2 tabular-nums ${
              selectedShelf === 'all'
                ? 'border-[#9A5B25] dark:border-[#C98A4B] font-bold text-[#241C16] dark:text-[#F4ECE0]'
                : 'border-transparent text-[#7D6D5B] dark:text-[#9E9282] hover:text-[#241C16] dark:hover:text-[#DFD6C7]'
            }`}
          >
            جميع الأرفف ({counts.all})
          </button>
          {shelves.map((shelf) => {
            const active = selectedShelf === shelf;
            const shelfCount = shelfCounts.get(shelf) || 0;
            return (
              <button
                key={shelf}
                type="button"
                onClick={() => setSelectedShelf(shelf)}
                className={`min-h-[36px] px-3 py-1 text-xs transition-colors whitespace-nowrap shrink-0 border-b-2 tabular-nums ${
                  active
                    ? 'border-[#9A5B25] dark:border-[#C98A4B] font-bold text-[#241C16] dark:text-[#F4ECE0]'
                    : 'border-transparent text-[#7D6D5B] dark:text-[#9E9282] hover:text-[#241C16] dark:hover:text-[#DFD6C7]'
                }`}
              >
                {shelf} ({shelfCount})
              </button>
            );
          })}

          {!addingShelf ? (
            <button
              type="button"
              onClick={() => setAddingShelf(true)}
              className="min-h-[36px] px-2.5 py-1 text-xs text-[#9A5B25] dark:text-[#D59656] hover:underline flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>رف جديد</span>
            </button>
          ) : (
            <form onSubmit={handleCreateShelf} className="flex items-center gap-1.5 shrink-0">
              <input
                type="text"
                value={newShelfName}
                onChange={(e) => setNewShelfName(e.target.value)}
                placeholder="اسم الرف..."
                autoFocus
                className="h-8 w-32 rounded-lg border border-[#CFC0A8] dark:border-[#3A332C] bg-[#FAF6EE] dark:bg-[#1B1815] px-2.5 text-xs focus:outline-none"
              />
              <button
                type="submit"
                className="h-8 px-2.5 rounded-lg bg-[#9A5B25] text-white text-xs font-medium"
              >
                حفظ
              </button>
              <button
                type="button"
                onClick={() => setAddingShelf(false)}
                className="h-8 px-2 text-xs text-[#7D6D5B]"
              >
                إلغاء
              </button>
            </form>
          )}
        </div>
      </section>

      {/* BOOKS DISPLAY: 3D INTERACTIVE LIBRARY, WOODEN SHELVES, OR DETAILED LIST */}
      {filteredBooks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CFC0A8] dark:border-[#3A332C] bg-[#EDE4D3]/50 dark:bg-[#1E1B18]/60 p-10 text-center space-y-3">
          <p className="font-arabic-book text-xl font-bold text-[#241C16] dark:text-[#EFE7DA]">
            لا توجد كتب في هذا العرض حالياً
          </p>
          <p className="text-sm text-[#7D6D5B] dark:text-[#9E9282] max-w-md mx-auto">
            يمكنك البحث عن آلاف الكتب العربية والإنجليزية المجانية أو استيراد ملفات EPUB و PDF من هاتفك.
          </p>
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={onGoExplore}
              className="min-h-[44px] px-5 rounded-xl bg-[#9A5B25] text-[#FAF4EA] text-sm font-bold inline-flex items-center gap-2 hover:bg-[#824B1D] transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>ابحث وأضف كتاباً</span>
            </button>
          </div>
        </div>
      ) : viewMode === '3d' ? (
        <Suspense
          fallback={
            <div className="h-[520px] sm:h-[600px] rounded-2xl border border-[#DDD1BC] dark:border-[#2E2924] bg-[#241A13] flex items-center justify-center text-sm text-[#DFC698]">
              جارٍ تجهيز المكتبة ثلاثية الأبعاد...
            </div>
          }
        >
          <Library3DView
            books={filteredBooks}
            shelves={selectedShelf === 'all' ? shelves : [selectedShelf]}
            nightMode={nightMode}
            onOpenBook={onOpenBook}
            onSelectBookDetails={onSelectBookDetails}
          />
        </Suspense>
      ) : viewMode === 'shelf' ? (
        <div className="space-y-9">
          {shelfRows.map((row, rowIdx) => (
            <div key={rowIdx} className="relative">
              {/* Books standing on the wooden shelf */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-5 gap-y-6 px-3 sm:px-6 items-end">
                {row.map((book) => (
                  <div key={book.id} className="group flex flex-col">
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => onOpenBook(book)}
                        className="block w-full text-right transition-transform duration-200 hover:-translate-y-1.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A5B25] rounded-sm"
                      >
                        <BookCoverArt
                          title={book.title}
                          author={book.author}
                          coverUrl={book.coverUrl}
                          accent={book.coverAccent}
                          language={book.language}
                          hasBookmark={book.bookmarks.length > 0}
                          progressPercent={book.progressPercent}
                        />
                      </button>

                      {/* Discrete details menu button */}
                      <button
                        type="button"
                        onClick={() => onSelectBookDetails(book)}
                        aria-label={`خيارات كتاب ${book.title}`}
                        className="absolute top-1.5 left-1.5 h-8 w-8 rounded-lg bg-black/50 text-[#FAF4EA] backdrop-blur-xs opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 flex items-center justify-center transition-opacity"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Tactile Walnut Wooden Shelf Ledge */}
              <div
                aria-hidden="true"
                className="wooden-shelf-ledge relative z-10 mt-0.5 h-3.5 w-full rounded-sm"
              />

              {/* Clean quiet caption & progress row below wooden shelf */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-5 gap-y-3 px-3 sm:px-6 pt-3">
                {row.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onSelectBookDetails(book)}
                    className="text-right space-y-0.5 group/meta"
                  >
                    <p
                      dir={book.direction}
                      className="text-sm font-bold text-[#241C16] dark:text-[#EFE7DA] truncate group-hover/meta:text-[#9A5B25] dark:group-hover/meta:text-[#D59656] transition-colors"
                    >
                      {book.title}
                    </p>
                    <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282] truncate tabular-nums">
                      {book.progressPercent >= 100
                        ? `مكتمل · ${book.totalPages} ص`
                        : book.currentPage > 0
                          ? `صفحة ${Math.min(book.totalPages, book.currentPage + 1)}/${book.totalPages} · ${book.progressPercent}%`
                          : `${book.author}`}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Organized Detailed List View */
        <div className="divide-y divide-[#DDD1BC] dark:divide-[#2A2520] rounded-2xl border border-[#DDD1BC] dark:border-[#2E2924] bg-[#FAF6EE] dark:bg-[#1B1815] overflow-hidden">
          {filteredBooks.map((book) => {
            const pageDisp = Math.min(book.totalPages, book.currentPage + 1);
            return (
              <div
                key={book.id}
                className="flex items-center gap-4 p-4 hover:bg-[#F2E9D8] dark:hover:bg-[#221E1A] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenBook(book)}
                  className="w-14 shrink-0"
                >
                  <BookCoverArt
                    title={book.title}
                    author={book.author}
                    coverUrl={book.coverUrl}
                    accent={book.coverAccent}
                    language={book.language}
                    showTitleOverlay={false}
                    progressPercent={book.progressPercent}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenBook(book)}
                  className="min-w-0 flex-1 text-right space-y-1.5"
                >
                  <p
                    dir={book.direction}
                    className={`${
                      book.language === 'ar' ? 'font-arabic-book text-lg' : 'font-english-book text-base'
                    } font-bold text-[#241C16] dark:text-[#EFE7DA] truncate`}
                  >
                    {book.title}
                  </p>
                  <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282] truncate tabular-nums">
                    {book.author} · {book.shelf} · صفحة {pageDisp} من {book.totalPages}
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="h-1.5 flex-1 max-w-xs overflow-hidden rounded-full bg-[#DFD2BC] dark:bg-[#312B25]">
                      <div
                        className="h-full rounded-full bg-[#9A5B25] dark:bg-[#C98A4B]"
                        style={{width: `${book.progressPercent}%`}}
                      />
                    </div>
                    <span className="text-xs font-semibold text-[#9A5B25] dark:text-[#D59656] tabular-nums">
                      {book.progressPercent}%
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectBookDetails(book)}
                  aria-label="تفاصيل الكتاب"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6C5D4E] dark:text-[#9E9282] hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
                >
                  <MoreHorizontal className="h-5 w-5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
