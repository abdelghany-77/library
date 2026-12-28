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
  X,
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
  onUpdateBook: (bookId: string, patch: Partial<Book>) => Promise<void>;
  onMoveBookInShelf: (bookId: string, direction: 'left' | 'right') => Promise<void>;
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
  onUpdateBook,
  onMoveBookInShelf,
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
    <div className="space-y-9 pb-6">
      {/* FOCAL ANCHOR: Editorial Continue Reading Centerpiece */}
      {resumeBook && (
        <section aria-label="متابعة القراءة" className="space-y-4">
          <div className="surface-card relative overflow-hidden rounded-3xl p-6 sm:p-8">
            {/* Subtle warm reading-lamp glow anchored behind the focal cover */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-20 h-64 w-64 rounded-full bg-[var(--accent-primary)]/10 blur-3xl"
            />

            <div className="relative flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-9">
              {/* Clickable Physical Hardcover */}
              <button
                type="button"
                onClick={() => onOpenBook(resumeBook)}
                aria-label={`فتح كتاب ${resumeBook.title}`}
                className="group mx-auto sm:mx-0 w-36 sm:w-40 shrink-0 rounded-sm transition-transform duration-300 hover:-translate-y-1.5 active:scale-[0.98] cursor-pointer"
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

              {/* Editorial Book Hierarchy & Progress */}
              <div className="flex-1 min-w-0 space-y-5 text-center sm:text-right">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold tracking-wide text-[var(--accent-primary)] inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>
                      {resumeBook.currentPage > 0 ? 'متابعة من آخر صفحة وصلت إليها' : 'مُختار لبدء القراءة'}
                    </span>
                  </p>
                  <h2
                    dir={resumeBook.direction}
                    className={`${
                      resumeBook.language === 'ar'
                        ? 'font-arabic-book text-3xl sm:text-4xl'
                        : 'font-english-book text-2xl sm:text-3xl'
                    } font-bold text-[var(--ink-primary)] leading-tight text-balance`}
                  >
                    {resumeBook.title}
                  </h2>
                  <p className="text-sm text-[var(--ink-secondary)]">
                    <span>{resumeBook.author}</span>
                    {resumeBook.currentChapterTitle && (
                      <span className="text-[var(--ink-muted)]"> · {resumeBook.currentChapterTitle}</span>
                    )}
                    <span className="text-[var(--ink-muted)]"> · {resumeBook.shelf}</span>
                  </p>
                </div>

                {/* Precision Reading Progress Bar */}
                <div className="space-y-2 max-w-xl mx-auto sm:mx-0">
                  <div className="flex items-center justify-between text-xs text-[var(--ink-muted)] tabular-nums">
                    <span>
                      الصفحة {Math.min(resumeBook.totalPages, resumeBook.currentPage + 1)} من{' '}
                      {resumeBook.totalPages}
                    </span>
                    <span className="font-semibold text-[var(--ink-secondary)]">
                      {resumeBook.progressPercent}% ·{' '}
                      {resumeBook.progressPercent >= 100
                        ? 'مكتمل'
                        : `متبقي ~${estimateRemainingMinutes(
                            resumeBook.currentPage,
                            resumeBook.totalPages,
                          )} دقيقة`}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                      style={{width: `${Math.max(3, resumeBook.progressPercent)}%`}}
                    />
                  </div>
                </div>

                {/* Primary & Quiet Secondary Actions */}
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenBook(resumeBook)}
                    className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shadow-xs cursor-pointer active:scale-[0.99]"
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
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    التفاصيل والعلامات
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Quick-Resume Strip for Additional Active Books */}
          {secondaryActiveBooks.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {secondaryActiveBooks.map((b) => {
                const pageNum = Math.min(b.totalPages, b.currentPage + 1);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onOpenBook(b)}
                    className="surface-card-interactive group flex items-center gap-3.5 rounded-2xl p-3.5 text-right cursor-pointer"
                  >
                    <div className="w-11 shrink-0">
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
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p
                        dir={b.direction}
                        className="text-sm font-bold text-[var(--ink-primary)] group-hover:text-[var(--accent-primary)] truncate transition-colors"
                      >
                        {b.title}
                      </p>
                      <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                        صفحة {pageNum} من {b.totalPages} · {b.progressPercent}%
                      </p>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent-primary)]"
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

      {/* LIBRARY ORGANIZATION HEADER & CONTROLS */}
      <section className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div className="space-y-1">
            <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
              مكتبتي الشخصية
            </h1>
            <p className="text-xs text-[var(--ink-muted)] tabular-nums">
              {counts.all} كتاب محفوظ محلياً · {counts.reading} قيد القراءة · {counts.finished} مكتمل
            </p>
          </div>

          {/* Search + Sort + View Mode + Quick Import */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[180px] sm:w-56">
              <label htmlFor="library-search" className="sr-only">
                ابحث في مكتبتك
              </label>
              <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-muted)]" />
              <input
                id="library-search"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث في مكتبتك..."
                className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] pr-9 pl-8 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="مسح البحث"
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 h-7 w-7 rounded-lg flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="relative flex items-center">
              <ArrowUpDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <select
                aria-label="ترتيب الكتب"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] pr-8 pl-3 text-xs font-medium text-[var(--ink-primary)] transition-colors cursor-pointer"
              >
                <option value="recent">الأحدث قراءة</option>
                <option value="progress">الأعلى تقدماً</option>
                <option value="added">المضاف حديثاً</option>
                <option value="title">أبجدياً</option>
              </select>
            </div>

            <div
              role="group"
              aria-label="طريقة عرض المكتبة"
              className="flex items-center rounded-xl bg-[var(--surface-subtle)] p-1 border border-[var(--border-hairline)]"
            >
              <button
                type="button"
                aria-pressed={viewMode === '3d'}
                onClick={() => setViewMode('3d')}
                aria-label="عرض المكتبة ثلاثية الأبعاد"
                title="مكتبة 3D"
                className={`min-h-[36px] px-2.5 flex items-center justify-center gap-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === '3d'
                    ? 'bg-[var(--surface-elevated)] text-[var(--accent-primary)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                <span>3D</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'shelf'}
                onClick={() => setViewMode('shelf')}
                aria-label="عرض الأرفف الخشبية"
                title="الأرفف"
                className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'shelf'
                    ? 'bg-[var(--surface-elevated)] text-[var(--accent-primary)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                aria-label="عرض القائمة"
                title="القائمة"
                className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[var(--surface-elevated)] text-[var(--accent-primary)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>

            <label
              title="استيراد EPUB أو PDF من جهازك"
              className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] text-[var(--ink-primary)] flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
            >
              <Upload className="h-4 w-4 text-[var(--accent-primary)]" />
              <span className="hidden md:inline text-xs font-semibold whitespace-nowrap">استيراد</span>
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

        {/* Status Filter Tabs + Custom Shelves Hairline Rail */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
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
                  aria-pressed={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                    active
                      ? 'bg-[var(--ink-primary)] text-[var(--surface-canvas)]'
                      : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setSelectedShelf('all')}
              className={`min-h-[40px] px-3 text-xs transition-colors whitespace-nowrap shrink-0 border-b-2 -mb-px tabular-nums cursor-pointer ${
                selectedShelf === 'all'
                  ? 'border-[var(--accent-primary)] font-bold text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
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
                  className={`min-h-[40px] px-3 text-xs transition-colors whitespace-nowrap shrink-0 border-b-2 -mb-px tabular-nums cursor-pointer ${
                    active
                      ? 'border-[var(--accent-primary)] font-bold text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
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
                className="min-h-[40px] px-3 text-xs font-semibold text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>رف جديد</span>
              </button>
            ) : (
              <form onSubmit={handleCreateShelf} className="flex items-center gap-1.5 py-1 shrink-0">
                <input
                  type="text"
                  value={newShelfName}
                  onChange={(e) => setNewShelfName(e.target.value)}
                  placeholder="اسم الرف..."
                  aria-label="اسم الرف الجديد"
                  autoFocus
                  className="h-9 w-36 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 text-xs text-[var(--ink-primary)]"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-on)] text-xs font-bold cursor-pointer"
                >
                  حفظ
                </button>
                <button
                  type="button"
                  onClick={() => setAddingShelf(false)}
                  className="h-9 px-2.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  إلغاء
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* BOOKS DISPLAY: 3D INTERACTIVE LIBRARY, WOODEN SHELVES, OR DETAILED LIST */}
      {filteredBooks.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-elevated)]/70 p-12 text-center space-y-3">
          <p className="font-arabic-book text-2xl font-bold text-[var(--ink-primary)]">
            لا توجد كتب في هذا العرض حالياً
          </p>
          <p className="text-sm text-[var(--ink-muted)] max-w-md mx-auto leading-relaxed">
            يمكنك البحث عن الكتب العربية والإنجليزية الموثّقة مجاناً أو استيراد ملفات EPUB و PDF مباشرة من جهازك.
          </p>
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={onGoExplore}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>ابحث وأضف كتاباً</span>
            </button>
          </div>
        </div>
      ) : viewMode === '3d' ? (
        <Suspense
          fallback={
            <div className="h-[520px] sm:h-[600px] rounded-3xl border border-[var(--border-hairline)] bg-[#221811] flex items-center justify-center text-sm text-[#E5CA9B]">
              جارٍ تجهيز المكتبة ثلاثية الأبعاد...
            </div>
          }
        >
          <Library3DView
            books={filteredBooks}
            shelves={selectedShelf === 'all' ? shelves : [selectedShelf]}
            allShelves={shelves}
            nightMode={nightMode}
            onOpenBook={onOpenBook}
            onSelectBookDetails={onSelectBookDetails}
            onUpdateBook={onUpdateBook}
            onMoveBookInShelf={onMoveBookInShelf}
          />
        </Suspense>
      ) : viewMode === 'shelf' ? (
        <div className="space-y-10">
          {shelfRows.map((row, rowIdx) => (
            <div key={rowIdx} className="relative">
              {/* Books standing upright on the wooden shelf */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-6 gap-y-6 px-3 sm:px-6 items-end">
                {row.map((book) => (
                  <div key={book.id} className="group flex flex-col">
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => onOpenBook(book)}
                        aria-label={`فتح كتاب ${book.title}`}
                        className="block w-full text-right transition-transform duration-200 hover:-translate-y-2 active:scale-[0.98] rounded-sm cursor-pointer"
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

                      {/* Accessible details menu button */}
                      <button
                        type="button"
                        onClick={() => onSelectBookDetails(book)}
                        aria-label={`خيارات كتاب ${book.title}`}
                        className="absolute top-1.5 left-1.5 h-9 w-9 rounded-lg bg-black/55 text-[#FAF4EA] backdrop-blur-xs opacity-95 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 flex items-center justify-center transition-opacity cursor-pointer"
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
                className="wooden-shelf-ledge relative z-10 mt-0.5 h-4 w-full rounded-sm"
              />

              {/* Clean quiet caption & progress row below shelf */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-6 gap-y-3 px-3 sm:px-6 pt-3.5">
                {row.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onSelectBookDetails(book)}
                    className="text-right space-y-0.5 group/meta cursor-pointer"
                  >
                    <p
                      dir={book.direction}
                      className="text-sm font-bold text-[var(--ink-primary)] truncate group-hover/meta:text-[var(--accent-primary)] transition-colors"
                    >
                      {book.title}
                    </p>
                    <p className="text-xs text-[var(--ink-muted)] truncate tabular-nums">
                      {book.progressPercent >= 100
                        ? `مكتمل · ${book.totalPages} ص`
                        : book.currentPage > 0
                          ? `صفحة ${Math.min(book.totalPages, book.currentPage + 1)}/${book.totalPages} · ${book.progressPercent}%`
                          : book.author}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Organized Editorial List View */
        <div className="surface-card divide-y divide-[var(--border-hairline)] rounded-2xl overflow-hidden">
          {filteredBooks.map((book) => {
            const pageDisp = Math.min(book.totalPages, book.currentPage + 1);
            return (
              <div
                key={book.id}
                className="flex items-center gap-4 p-4 hover:bg-[var(--surface-subtle)]/70 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenBook(book)}
                  aria-label={`فتح كتاب ${book.title}`}
                  className="w-14 shrink-0 cursor-pointer transition-transform duration-200 hover:-translate-y-0.5"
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
                  className="min-w-0 flex-1 text-right space-y-1.5 cursor-pointer"
                >
                  <p
                    dir={book.direction}
                    className={`${
                      book.language === 'ar' ? 'font-arabic-book text-lg' : 'font-english-book text-base'
                    } font-bold text-[var(--ink-primary)] truncate`}
                  >
                    {book.title}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)] truncate tabular-nums">
                    {book.author} · {book.shelf} · صفحة {pageDisp} من {book.totalPages}
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="h-1.5 flex-1 max-w-xs overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent-primary)]"
                        style={{width: `${book.progressPercent}%`}}
                      />
                    </div>
                    <span className="text-xs font-bold text-[var(--accent-primary)] tabular-nums">
                      {book.progressPercent}%
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectBookDetails(book)}
                  aria-label={`تفاصيل كتاب ${book.title}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)] shrink-0 transition-colors cursor-pointer"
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
