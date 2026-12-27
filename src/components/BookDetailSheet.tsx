import {useState} from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  FolderOpen,
  Quote,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {Book, BookStatus} from '../types/book';
import {estimateRemainingMinutes, formatReadingDuration} from '../services/pagination';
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#F6F0E4] dark:bg-[#191613] text-[#241C16] dark:text-[#DFD6C7] border border-[#DDD1BC] dark:border-[#2E2924] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="h-1.5 w-10 rounded-full bg-[#C9BBA4] dark:bg-[#3A332C]" />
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
                    book.language === 'ar' ? 'font-arabic-book text-xl' : 'font-english-book text-lg'
                  } font-bold leading-snug text-[#241C16] dark:text-[#EFE7DA]`}
                >
                  {book.title}
                </h2>
                <button
                  onClick={onClose}
                  aria-label="إغلاق"
                  className="min-h-[44px] min-w-[44px] -mt-2 -ml-2 flex items-center justify-center rounded-xl text-[#6C5D4E] dark:text-[#9E9282] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <p className="text-sm text-[#6C5D4E] dark:text-[#A99C8B]">{book.author}</p>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#7D6D5B] dark:text-[#8E8172] tabular-nums pt-0.5">
                <span>{book.language === 'ar' ? 'العربية' : 'English'}</span>
                <span aria-hidden="true">·</span>
                <span>{book.totalPages} صفحة</span>
                <span aria-hidden="true">·</span>
                <span>{book.shelf}</span>
              </div>

              {book.description && (
                <p className="text-xs leading-relaxed text-[#5E5042] dark:text-[#B4A796] line-clamp-3 pt-1">
                  {book.description}
                </p>
              )}
            </div>
          </div>

          {/* Exact Reading Progress Box */}
          <div className="rounded-xl bg-[#EDE4D3] dark:bg-[#221E1A] p-4 space-y-3.5">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-[#241C16] dark:text-[#EFE7DA]">
                تقدم القراءة المحفوظ
              </span>
              <span className="font-bold text-[#9A5B25] dark:text-[#D59656] tabular-nums">
                {book.progressPercent}%
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-[#D9CCB6] dark:bg-[#332D27]">
              <div
                className="h-full rounded-full bg-[#9A5B25] dark:bg-[#C98A4B] transition-all duration-300"
                style={{width: `${book.progressPercent}%`}}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded-lg bg-[#F6F0E4]/80 dark:bg-[#191613] px-2 py-2.5">
                <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282]">آخر صفحة</p>
                <p className="text-sm font-bold tabular-nums mt-0.5">
                  {currentPageDisplay} / {book.totalPages}
                </p>
              </div>
              <div className="rounded-lg bg-[#F6F0E4]/80 dark:bg-[#191613] px-2 py-2.5">
                <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282]">وقت القراءة</p>
                <p className="text-sm font-bold tabular-nums mt-0.5">
                  {formatReadingDuration(book.readingSeconds)}
                </p>
              </div>
              <div className="rounded-lg bg-[#F6F0E4]/80 dark:bg-[#191613] px-2 py-2.5">
                <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282]">المتبقي</p>
                <p className="text-sm font-bold tabular-nums mt-0.5">
                  {book.progressPercent >= 100 ? 'مكتمل' : `~${remainingMin} د`}
                </p>
              </div>
            </div>

            {book.currentChapterTitle && (
              <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282] truncate">
                توقفت عند: <span className="font-medium text-[#241C16] dark:text-[#DFD6C7]">{book.currentChapterTitle}</span>
              </p>
            )}

            {/* Manual Last-Page Sync Input */}
            <div className="flex items-center gap-2 pt-1 border-t border-[#DDD1BC] dark:border-[#2E2924]">
              <label
                htmlFor="manual-page-input"
                className="text-xs text-[#6C5D4E] dark:text-[#9E9282] shrink-0"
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
                className="w-20 rounded-lg border border-[#D4C5AE] dark:border-[#3A332C] bg-[#F6F0E4] dark:bg-[#141210] px-2.5 py-1.5 text-sm font-medium tabular-nums text-center focus:outline-none focus:ring-2 focus:ring-[#9A5B25]/40"
              />
              <button
                type="button"
                onClick={handleManualPageSave}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#241C16] dark:bg-[#DFD6C7] text-[#F6F0E4] dark:text-[#141210] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                حفظ الصفحة
              </button>
              {book.progressPercent > 0 && (
                <button
                  type="button"
                  onClick={handleResetProgress}
                  title="إعادة التقدم للبداية"
                  className="mr-auto min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#7D6D5B] hover:text-[#8F2D2D] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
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
            className="w-full min-h-[48px] rounded-xl bg-[#9A5B25] hover:bg-[#844C1E] dark:bg-[#C98A4B] dark:hover:bg-[#B87A3E] text-[#FAF4EA] dark:text-[#141210] font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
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
              <p className="text-xs font-semibold text-[#6C5D4E] dark:text-[#9E9282] flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>حالة القراءة</span>
              </p>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#EDE4D3] dark:bg-[#221E1A] p-1">
                {STATUS_OPTIONS.map((opt) => {
                  const active = book.status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onUpdateBook(book.id, {
                          status: opt.value,
                          progressPercent: opt.value === 'finished' ? 100 : book.progressPercent,
                          completedAt: opt.value === 'finished' ? Date.now() : null,
                        })
                      }
                      className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#F6F0E4] dark:bg-[#332D27] text-[#241C16] dark:text-[#F5EEE2] shadow-xs'
                          : 'text-[#6C5D4E] dark:text-[#9E9282] hover:text-[#241C16] dark:hover:text-[#DFD6C7]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#6C5D4E] dark:text-[#9E9282] flex items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5" />
                <span>الرف المخصص</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {shelves.map((shelf) => {
                  const active = book.shelf === shelf;
                  return (
                    <button
                      key={shelf}
                      type="button"
                      onClick={() => onUpdateBook(book.id, {shelf})}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#241C16] dark:bg-[#DFD6C7] text-[#F6F0E4] dark:text-[#141210]'
                          : 'bg-[#EDE4D3] dark:bg-[#221E1A] text-[#5C4E41] dark:text-[#B4A796] hover:bg-[#E2D6C0] dark:hover:bg-[#2C2722]'
                      }`}
                    >
                      {shelf}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bookmarks & Highlights Quick Jump */}
          {(book.bookmarks.length > 0 || book.highlights.length > 0) && (
            <div className="space-y-3 pt-2 border-t border-[#DDD1BC] dark:border-[#2E2924]">
              {book.bookmarks.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#6C5D4E] dark:text-[#9E9282] flex items-center gap-1.5">
                    <Bookmark className="h-3.5 w-3.5 text-[#8F2D2D]" />
                    <span>العلامات المرجعية ({book.bookmarks.length})</span>
                  </p>
                  <div className="space-y-1.5">
                    {book.bookmarks.map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => onOpenBook(book, bm.pageIndex)}
                        className="w-full text-right rounded-xl bg-[#EDE4D3]/70 dark:bg-[#221E1A] hover:bg-[#E5D9C3] dark:hover:bg-[#2B2621] p-3 transition-colors"
                      >
                        <div className="flex items-center justify-between text-xs text-[#8F2D2D] dark:text-[#D57373] font-medium mb-1">
                          <span className="truncate">{bm.chapterTitle}</span>
                          <span className="tabular-nums shrink-0 mr-2">صفحة {bm.pageIndex + 1}</span>
                        </div>
                        <p className="text-xs text-[#5E5042] dark:text-[#B4A796] line-clamp-2">
                          {bm.excerpt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {book.highlights.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#6C5D4E] dark:text-[#9E9282] flex items-center gap-1.5">
                    <Quote className="h-3.5 w-3.5 text-[#9A5B25]" />
                    <span>الاقتباسات والملاحظات ({book.highlights.length})</span>
                  </p>
                  <div className="space-y-1.5">
                    {book.highlights.map((hl) => (
                      <button
                        key={hl.id}
                        type="button"
                        onClick={() => onOpenBook(book, hl.pageIndex)}
                        className="w-full text-right rounded-xl bg-[#EDE4D3]/70 dark:bg-[#221E1A] hover:bg-[#E5D9C3] dark:hover:bg-[#2B2621] p-3 transition-colors"
                      >
                        <p
                          dir={book.direction}
                          className="text-xs font-medium text-[#241C16] dark:text-[#EFE7DA] line-clamp-2"
                        >
                          «{hl.text}»
                        </p>
                        {hl.note && (
                          <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282] mt-1">
                            {hl.note}
                          </p>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Meta & Safe Delete */}
          <div className="flex items-center justify-between pt-3 border-t border-[#DDD1BC] dark:border-[#2E2924]">
            <span className="text-[11px] text-[#7D6D5B] dark:text-[#8E8172] flex items-center gap-1">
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
                className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-[#8F2D2D] dark:text-[#D57373] hover:bg-[#8F2D2D]/10 flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف الكتاب</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[38px] px-3 rounded-lg text-xs text-[#6C5D4E] dark:text-[#9E9282]"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteBook(book.id);
                    onClose();
                  }}
                  className="min-h-[38px] px-3.5 rounded-lg text-xs font-semibold bg-[#8F2D2D] text-white"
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
