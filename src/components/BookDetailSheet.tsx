import {useEffect, useState} from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  FolderOpen,
  Palette,
  Quote,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {Book, BookStatus} from '../types/book';
import {estimateRemainingMinutes, formatReadingDuration} from '../services/pagination';
import {ARCHIVAL_COVER_SWATCHES} from '../utils/coverPalette';
import {BookCoverArt} from './BookCoverArt';

interface BookDetailSheetProps {
  book: Book;
  shelves: string[];
  onClose: () => void;
  onOpenBook: (book: Book, targetPage?: number) => void;
  onUpdateBook: (bookId: string, patch: Partial<Book>) => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
}

const STATUS_OPTIONS: Array<{value: BookStatus; label: string}> = [
  {value: 'reading', label: 'أقرأه حالياً'},
  {value: 'want', label: 'قائمة القراءة'},
  {value: 'finished', label: 'مكتمل'},
];

export function BookDetailSheet({
  book,
  shelves,
  onClose,
  onOpenBook,
  onUpdateBook,
  onDeleteBook,
}: BookDetailSheetProps) {
  const [manualPage, setManualPage] = useState(String(book.currentPage + 1));
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const remainingMin = estimateRemainingMinutes(book.currentPage, book.totalPages);
  const currentPageDisplay = Math.min(book.totalPages, book.currentPage + 1);

  const handleManualPageSave = async () => {
    const parsed = Number(manualPage);
    if (!Number.isFinite(parsed)) return;
    const clampedPage = Math.max(1, Math.min(book.totalPages, Math.round(parsed)));
    const pageIndex = clampedPage - 1;
    const percent =
      book.totalPages <= 1 ? 100 : Math.round(((pageIndex + 1) / book.totalPages) * 100);
    await onUpdateBook(book.id, {
      currentPage: pageIndex,
      progressPercent: percent,
      status: percent >= 100 ? 'finished' : 'reading',
      lastReadAt: Date.now(),
      completedAt: percent >= 100 ? Date.now() : null,
    });
  };

  const handleResetProgress = async () => {
    setManualPage('1');
    await onUpdateBook(book.id, {
      currentPage: 0,
      currentChapterIndex: 0,
      charOffset: 0,
      progressPercent: 0,
      status: 'want',
      completedAt: null,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`تفاصيل كتاب ${book.title}`}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-fade-up w-full sm:max-w-xl max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[var(--surface-elevated)] text-[var(--ink-primary)] border border-[var(--border-hairline)]"
        style={{boxShadow: 'var(--shadow-sheet)'}}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="h-1.5 w-10 rounded-full bg-[var(--border-strong)]" />
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {/* Header with Cover + Book Info */}
          <div className="flex items-start gap-4">
            <div className="w-24 shrink-0">
              <BookCoverArt
                title={book.title}
                author={book.author}
                coverUrl={book.coverUrl}
                accent={book.coverAccent}
                language={book.language}
                hasBookmark={book.bookmarks.length > 0}
                progressPercent={book.progressPercent}
              />
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <h2
                  dir={book.direction}
                  className={`${
                    book.language === 'ar' ? 'font-arabic-book text-xl sm:text-2xl' : 'font-english-book text-lg'
                  } font-bold leading-snug text-[var(--ink-primary)]`}
                >
                  {book.title}
                </h2>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="إغلاق"
                  className="min-h-[44px] min-w-[44px] -mt-2 -ml-2 flex items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <p className="text-sm text-[var(--ink-secondary)]">{book.author}</p>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums pt-0.5">
                <span>{book.language === 'ar' ? 'العربية' : 'English'}</span>
                <span aria-hidden="true">·</span>
                <span>{book.totalPages} صفحة</span>
                <span aria-hidden="true">·</span>
                <span>{book.shelf}</span>
              </div>

              {book.description && (
                <p className="text-xs leading-relaxed text-[var(--ink-muted)] line-clamp-3 pt-1">
                  {book.description}
                </p>
              )}
            </div>
          </div>

          {/* Flattened Editorial Progress Summary (Zero Nested Cards-Within-Cards) */}
          <div className="rounded-2xl bg-[var(--surface-subtle)]/80 border border-[var(--border-hairline)] p-4 space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="font-bold text-[var(--ink-primary)]">تقدم القراءة المحفوظ</span>
              <span className="font-bold text-[var(--accent-primary)] tabular-nums">
                {book.progressPercent}%
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
              <div
                className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                style={{width: `${book.progressPercent}%`}}
              />
            </div>

            <div className="grid grid-cols-3 divide-x divide-x-reverse divide-[var(--border-hairline)] text-center py-1">
              <div className="px-2">
                <p className="text-[11px] text-[var(--ink-muted)]">آخر صفحة</p>
                <p className="text-sm font-bold tabular-nums text-[var(--ink-primary)] mt-0.5">
                  {currentPageDisplay} / {book.totalPages}
                </p>
              </div>
              <div className="px-2">
                <p className="text-[11px] text-[var(--ink-muted)]">وقت القراءة</p>
                <p className="text-sm font-bold tabular-nums text-[var(--ink-primary)] mt-0.5">
                  {formatReadingDuration(book.readingSeconds)}
                </p>
              </div>
              <div className="px-2">
                <p className="text-[11px] text-[var(--ink-muted)]">المتبقي</p>
                <p className="text-sm font-bold tabular-nums text-[var(--ink-primary)] mt-0.5">
                  {book.progressPercent >= 100 ? 'مكتمل' : `~${remainingMin} د`}
                </p>
              </div>
            </div>

            {book.currentChapterTitle && (
              <p className="text-xs text-[var(--ink-muted)] truncate">
                توقفت عند:{' '}
                <span className="font-semibold text-[var(--ink-primary)]">
                  {book.currentChapterTitle}
                </span>
              </p>
            )}

            {/* Manual Last-Page Sync Input */}
            <div className="flex items-center gap-2 pt-3 border-t border-[var(--border-hairline)]">
              <label
                htmlFor="manual-page-input"
                className="text-xs font-medium text-[var(--ink-secondary)] shrink-0"
              >
                ضبط صفحة الوصول:
              </label>
              <input
                id="manual-page-input"
                type="number"
                min={1}
                max={book.totalPages}
                value={manualPage}
                onChange={(e) => setManualPage(e.target.value)}
                className="w-20 min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 text-sm font-semibold tabular-nums text-center text-[var(--ink-primary)]"
              />
              <button
                type="button"
                onClick={handleManualPageSave}
                className="min-h-[38px] px-3.5 rounded-lg bg-[var(--ink-primary)] text-[var(--surface-canvas)] text-xs font-bold hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
              >
                حفظ الصفحة
              </button>
              {book.progressPercent > 0 && (
                <button
                  type="button"
                  onClick={handleResetProgress}
                  title="إعادة التقدم للبداية"
                  aria-label="إعادة التقدم للبداية"
                  className="mr-auto min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Primary Open CTA */}
          <button
            type="button"
            onClick={() => onOpenBook(book)}
            className="w-full min-h-[48px] rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer"
          >
            <BookOpen className="h-4 w-4" />
            <span>
              {book.currentPage > 0
                ? `متابعة القراءة من الصفحة ${currentPageDisplay}`
                : 'ابدأ القراءة الآن'}
            </span>
          </button>

          {/* Status & Shelf Organization */}
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-secondary)] flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>حالة القراءة</span>
              </p>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--surface-subtle)] p-1 border border-[var(--border-hairline)]">
                {STATUS_OPTIONS.map((opt) => {
                  const active = book.status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        onUpdateBook(book.id, {
                          status: opt.value,
                          progressPercent: opt.value === 'finished' ? 100 : book.progressPercent,
                          completedAt: opt.value === 'finished' ? Date.now() : null,
                        })
                      }
                      className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-secondary)] flex items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>الرف المخصص</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {shelves.map((shelf) => {
                  const active = book.shelf === shelf;
                  return (
                    <button
                      key={shelf}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateBook(book.id, {shelf})}
                      className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[var(--ink-primary)] text-[var(--surface-canvas)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {shelf}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-secondary)] flex items-center gap-1.5">
                <Palette className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>لون الغلاف والعمود في المكتبة</span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {ARCHIVAL_COVER_SWATCHES.map((swatch) => {
                  const active = book.coverAccent?.toLowerCase() === swatch.color.toLowerCase();
                  return (
                    <button
                      key={swatch.color}
                      type="button"
                      title={swatch.label}
                      aria-label={`اختيار لون ${swatch.label}`}
                      aria-pressed={active}
                      onClick={() => onUpdateBook(book.id, {coverAccent: swatch.color})}
                      className={`h-8 w-8 rounded-full transition-transform cursor-pointer ${
                        active
                          ? 'ring-2 ring-offset-2 ring-[var(--accent-primary)] ring-offset-[var(--surface-elevated)] scale-110'
                          : 'ring-1 ring-black/20 hover:scale-105'
                      }`}
                      style={{backgroundColor: swatch.color}}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bookmarks & Highlights Quick Jump */}
          {(book.bookmarks.length > 0 || book.highlights.length > 0) && (
            <div className="space-y-3.5 pt-3 border-t border-[var(--border-hairline)]">
              {book.bookmarks.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--ink-secondary)] flex items-center gap-1.5">
                    <Bookmark className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                    <span>العلامات المرجعية ({book.bookmarks.length})</span>
                  </p>
                  <div className="space-y-1.5">
                    {book.bookmarks.map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => onOpenBook(book, bm.pageIndex)}
                        className="w-full text-right rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] p-3 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs text-[var(--status-danger)] font-semibold mb-1">
                          <span className="truncate">{bm.chapterTitle}</span>
                          <span className="tabular-nums shrink-0 mr-2">صفحة {bm.pageIndex + 1}</span>
                        </div>
                        <p className="text-xs text-[var(--ink-secondary)] line-clamp-2">
                          {bm.excerpt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {book.highlights.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--ink-secondary)] flex items-center gap-1.5">
                    <Quote className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    <span>الاقتباسات والملاحظات ({book.highlights.length})</span>
                  </p>
                  <div className="space-y-1.5">
                    {book.highlights.map((hl) => (
                      <button
                        key={hl.id}
                        type="button"
                        onClick={() => onOpenBook(book, hl.pageIndex)}
                        className="w-full text-right rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] p-3 transition-colors cursor-pointer"
                      >
                        <p
                          dir={book.direction}
                          className="text-xs font-semibold text-[var(--ink-primary)] line-clamp-2"
                        >
                          «{hl.text}»
                        </p>
                        {hl.note && (
                          <p className="text-[11px] text-[var(--ink-muted)] mt-1">{hl.note}</p>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Meta & Safe Delete */}
          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-hairline)]">
            <span className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              <span>
                {book.lastReadAt
                  ? `آخر قراءة: ${new Date(book.lastReadAt).toLocaleDateString('ar-EG')}`
                  : 'لم يُقرأ بعد'}
              </span>
            </span>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف الكتاب</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[40px] px-3 rounded-xl text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteBook(book.id);
                    onClose();
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl text-xs font-bold bg-[var(--status-danger)] text-white cursor-pointer"
                >
                  تأكيد الحذف
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
