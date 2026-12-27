import {useMemo} from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Flame,
  Quote,
  Target,
} from 'lucide-react';
import type {Book, ReadingSession} from '../types/book';
import {formatReadingDuration} from '../services/pagination';
import {getTodayKey} from '../services/storage';
import {BookCoverArt} from './BookCoverArt';

interface ProgressViewProps {
  books: Book[];
  sessions: ReadingSession[];
  dailyGoalMinutes: number;
  onChangeDailyGoal: (minutes: number) => void;
  onOpenBook: (book: Book, pageIndex?: number) => void;
}

const ARABIC_DAYS = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

function computeStreak(sessions: ReadingSession[]): number {
  const activeDates = new Set(
    sessions.filter((s) => s.minutes >= 0.2 || s.pagesTurned > 0).map((s) => s.date),
  );
  if (activeDates.size === 0) return 0;

  let streak = 0;
  const cursor = new Date();
  const formatDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;

  // Allow streak to stay alive if user read yesterday even if not yet today
  if (!activeDates.has(formatDate(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (activeDates.has(formatDate(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function ProgressView({
  books,
  sessions,
  dailyGoalMinutes,
  onChangeDailyGoal,
  onOpenBook,
}: ProgressViewProps) {
  const todayKey = getTodayKey();
  const todaySession = sessions.find((s) => s.date === todayKey);
  const todayMinutes = Math.round(todaySession?.minutes || 0);
  const todayPages = todaySession?.pagesTurned || 0;
  const goalPercent = Math.min(100, Math.round((todayMinutes / Math.max(1, dailyGoalMinutes)) * 100));

  const streak = useMemo(() => computeStreak(sessions), [sessions]);

  const totals = useMemo(() => {
    const finishedCount = books.filter((b) => b.status === 'finished').length;
    const totalReadingSeconds = books.reduce((sum, b) => sum + (b.readingSeconds || 0), 0);
    const totalPagesReached = books.reduce(
      (sum, b) => sum + (b.currentPage > 0 || b.progressPercent > 0 ? b.currentPage + 1 : 0),
      0,
    );
    return {finishedCount, totalReadingSeconds, totalPagesReached};
  }, [books]);

  // Build last 7 days bar chart data
  const last7Days = useMemo(() => {
    const sessionMap = new Map(sessions.map((s) => [s.date, s]));
    const days: Array<{date: string; label: string; minutes: number; pages: number; isToday: boolean}> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate(),
      ).padStart(2, '0')}`;
      const s = sessionMap.get(key);
      days.push({
        date: key,
        label: ARABIC_DAYS[d.getDay()],
        minutes: Math.round(s?.minutes || 0),
        pages: s?.pagesTurned || 0,
        isToday: i === 0,
      });
    }
    return days;
  }, [sessions]);

  const maxChartMinutes = Math.max(dailyGoalMinutes, ...last7Days.map((d) => d.minutes), 10);

  // Collect all bookmarks & highlights across the entire library
  const allNotes = useMemo(() => {
    const items: Array<{
      id: string;
      kind: 'bookmark' | 'highlight';
      book: Book;
      pageIndex: number;
      chapterTitle: string;
      text: string;
      note?: string;
      createdAt: number;
    }> = [];
    for (const book of books) {
      for (const bm of book.bookmarks) {
        items.push({
          id: bm.id,
          kind: 'bookmark',
          book,
          pageIndex: bm.pageIndex,
          chapterTitle: bm.chapterTitle,
          text: bm.excerpt,
          createdAt: bm.createdAt,
        });
      }
      for (const hl of book.highlights) {
        items.push({
          id: hl.id,
          kind: 'highlight',
          book,
          pageIndex: hl.pageIndex,
          chapterTitle: hl.chapterTitle,
          text: hl.text,
          note: hl.note,
          createdAt: hl.createdAt,
        });
      }
    }
    return items.sort((a, b) => b.createdAt - a.createdAt);
  }, [books]);

  // SVG progress ring geometry
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (goalPercent / 100) * circumference;

  return (
    <div className="space-y-8 pb-6">
      <div className="space-y-1">
        <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[#241C16] dark:text-[#F4ECE0]">
          تتبع تقدم القراءة
        </h1>
        <p className="text-sm text-[#6C5D4E] dark:text-[#9E9282]">
          يُحفظ موضع آخر صفحة تلقائياً عند كل تقليب، مع سجل يومي لوتيرة قراءتك بدون إنترنت.
        </p>
      </div>

      {/* Top Row: Daily Goal Ring + 4 Key Reading Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Daily Reading Goal Card */}
        <div className="lg:col-span-5 rounded-2xl bg-[#EDE4D3] dark:bg-[#1E1B18] border border-[#DDD1BC] dark:border-[#2E2924] p-5 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[#241C16] dark:text-[#F4ECE0] flex items-center gap-1.5">
                <Target className="h-4 w-4 text-[#9A5B25] dark:text-[#D59656]" />
                <span>هدف القراءة اليومي</span>
              </p>
              <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282] tabular-nums">
                {todayMinutes} دقيقة من {dailyGoalMinutes} دقيقة · {todayPages} صفحة اليوم
              </p>
            </div>
          </div>

          <div className="flex items-center gap-6">
            <div className="relative h-28 w-28 shrink-0">
              <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  className="text-[#D8CBB4] dark:text-[#302A24]"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="text-[#9A5B25] dark:text-[#C98A4B] transition-all duration-500"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-bold tabular-nums text-[#241C16] dark:text-[#F4ECE0]">
                  {goalPercent}%
                </span>
                <span className="text-[10px] text-[#7D6D5B] dark:text-[#9E9282]">اليوم</span>
              </div>
            </div>

            <div className="flex-1 space-y-2.5">
              <p className="text-xs text-[#5E5042] dark:text-[#B4A796]">تعديل هدفك اليومي:</p>
              <div className="grid grid-cols-2 gap-1.5">
                {[15, 25, 45, 60].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => onChangeDailyGoal(mins)}
                    className={`min-h-[38px] rounded-xl text-xs font-medium tabular-nums transition-colors ${
                      dailyGoalMinutes === mins
                        ? 'bg-[#241C16] dark:bg-[#DFD6C7] text-[#F6F0E4] dark:text-[#141210] font-bold'
                        : 'bg-[#F6F0E4] dark:bg-[#141210] text-[#5C4E41] dark:text-[#A99C8B] hover:bg-[#FAF6EE]'
                    }`}
                  >
                    {mins} دقيقة
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 4 Summary Metrics + 7-Day Activity Chart */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-4 space-y-1">
              <div className="flex items-center justify-between text-[#9A5B25] dark:text-[#D59656]">
                <span className="text-xs text-[#7D6D5B] dark:text-[#9E9282]">السلسلة</span>
                <Flame className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[#241C16] dark:text-[#F4ECE0]">
                {streak}
              </p>
              <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282]">يوم متتالي</p>
            </div>

            <div className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-4 space-y-1">
              <div className="flex items-center justify-between text-[#2B6640] dark:text-[#7AC493]">
                <span className="text-xs text-[#7D6D5B] dark:text-[#9E9282]">المكتمل</span>
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[#241C16] dark:text-[#F4ECE0]">
                {totals.finishedCount}
              </p>
              <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282]">
                من أصل {books.length} كتاب
              </p>
            </div>

            <div className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-4 space-y-1">
              <div className="flex items-center justify-between text-[#7D6D5B] dark:text-[#9E9282]">
                <span className="text-xs">وقت القراءة</span>
                <Clock className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[#241C16] dark:text-[#F4ECE0]">
                {formatReadingDuration(totals.totalReadingSeconds)}
              </p>
              <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282]">إجمالي الجلسات</p>
            </div>

            <div className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-4 space-y-1">
              <div className="flex items-center justify-between text-[#7D6D5B] dark:text-[#9E9282]">
                <span className="text-xs">الصفحات</span>
                <BookOpen className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[#241C16] dark:text-[#F4ECE0]">
                {totals.totalPagesReached}
              </p>
              <p className="text-[11px] text-[#7D6D5B] dark:text-[#9E9282]">صفحة تم الوصول لها</p>
            </div>
          </div>

          {/* 7-Day Activity Chart */}
          <div className="flex-1 rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#241C16] dark:text-[#EFE7DA]">
                نشاط القراءة خلال آخر 7 أيام
              </span>
              <span className="text-[#7D6D5B] dark:text-[#9E9282] tabular-nums">
                الدقائق اليومية
              </span>
            </div>

            <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
              {last7Days.map((day) => {
                const heightPct = Math.max(6, Math.round((day.minutes / maxChartMinutes) * 100));
                return (
                  <div key={day.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[10px] text-[#7D6D5B] dark:text-[#9E9282] tabular-nums">
                      {day.minutes > 0 ? `${day.minutes}د` : ''}
                    </span>
                    <div className="w-full max-w-[30px] flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-md transition-all duration-300 ${
                          day.isToday
                            ? 'bg-[#9A5B25] dark:bg-[#C98A4B]'
                            : day.minutes > 0
                              ? 'bg-[#C4A57B] dark:bg-[#6E5438]'
                              : 'bg-[#E5DAC6] dark:bg-[#2A2520]'
                        }`}
                        style={{height: `${day.minutes > 0 ? heightPct : 8}%`}}
                      />
                    </div>
                    <span
                      className={`text-[10px] ${
                        day.isToday
                          ? 'font-bold text-[#9A5B25] dark:text-[#D59656]'
                          : 'text-[#7D6D5B] dark:text-[#9E9282]'
                      }`}
                    >
                      {day.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Per-Book Exact Saved Last-Page Ledger */}
      <section className="space-y-3">
        <h2 className="font-arabic-book text-xl font-bold text-[#241C16] dark:text-[#F4ECE0]">
          سجل آخر صفحة محفوظة لكل كتاب
        </h2>

        <div className="divide-y divide-[#DDD1BC] dark:divide-[#2A2520] rounded-2xl border border-[#DDD1BC] dark:border-[#2E2924] bg-[#FAF6EE] dark:bg-[#1B1815] overflow-hidden">
          {books.map((book) => {
            const pageNum = Math.min(book.totalPages, book.currentPage + 1);
            const remainingPages = Math.max(0, book.totalPages - pageNum);
            const estRemMins = Math.ceil(remainingPages * 1.1);
            const estDaysToFinish =
              remainingPages > 0 ? Math.max(1, Math.ceil(estRemMins / Math.max(5, dailyGoalMinutes))) : 0;

            return (
              <div
                key={book.id}
                className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 hover:bg-[#F3EBD9] dark:hover:bg-[#221E1A] transition-colors"
              >
                <div className="flex items-center gap-3.5 flex-1 min-w-0">
                  <div className="w-12 shrink-0">
                    <BookCoverArt
                      title={book.title}
                      author={book.author}
                      coverUrl={book.coverUrl}
                      accent={book.coverAccent}
                      language={book.language}
                      showTitleOverlay={false}
                      progressPercent={book.progressPercent}
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        dir={book.direction}
                        className="font-bold text-sm text-[#241C16] dark:text-[#EFE7DA] truncate"
                      >
                        {book.title}
                      </p>
                      <span className="text-xs font-bold text-[#9A5B25] dark:text-[#D59656] tabular-nums shrink-0">
                        {book.progressPercent}%
                      </span>
                    </div>

                    <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282] truncate tabular-nums">
                      الصفحة {pageNum} من {book.totalPages}
                      {book.currentChapterTitle ? ` · ${book.currentChapterTitle}` : ''} ·{' '}
                      {formatReadingDuration(book.readingSeconds)}
                      {estDaysToFinish > 0
                        ? ` · متوقع الإنهاء خلال ${estDaysToFinish} ${estDaysToFinish === 1 ? 'يوم' : 'أيام'}`
                        : ' · مكتمل'}
                    </p>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DFD2BC] dark:bg-[#312B25]">
                      <div
                        className="h-full rounded-full bg-[#9A5B25] dark:bg-[#C98A4B]"
                        style={{width: `${book.progressPercent}%`}}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenBook(book)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#EDE4D3] hover:bg-[#9A5B25] hover:text-[#FAF4EA] dark:bg-[#2A2520] dark:hover:bg-[#C98A4B] dark:hover:text-[#141210] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                >
                  {book.currentPage > 0 ? `أكمل من ص ${pageNum}` : 'ابدأ القراءة'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bookmarks & Highlights Notebook */}
      <section className="space-y-3">
        <h2 className="font-arabic-book text-xl font-bold text-[#241C16] dark:text-[#F4ECE0]">
          دفتر العلامات والاقتباسات ({allNotes.length})
        </h2>

        {allNotes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#CFC0A8] dark:border-[#3A332C] p-8 text-center text-sm text-[#7D6D5B] dark:text-[#9E9282]">
            العلامات المرجعية والاقتباسات التي تحفظها أثناء القراءة ستظهر هنا مرتبة للرجوع إليها بضغطة واحدة.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {allNotes.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onOpenBook(entry.book, entry.pageIndex)}
                className="text-right rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] hover:border-[#9A5B25]/50 p-4 space-y-2 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#241C16] dark:text-[#EFE7DA] flex items-center gap-1.5 truncate">
                    {entry.kind === 'bookmark' ? (
                      <Bookmark className="h-3.5 w-3.5 text-[#8F2D2D] shrink-0" />
                    ) : (
                      <Quote className="h-3.5 w-3.5 text-[#9A5B25] shrink-0" />
                    )}
                    <span className="truncate">{entry.book.title}</span>
                  </span>
                  <span className="text-[#7D6D5B] dark:text-[#9E9282] tabular-nums shrink-0">
                    ص {entry.pageIndex + 1}
                  </span>
                </div>
                <p
                  dir={entry.book.direction}
                  className="text-sm text-[#3A2F26] dark:text-[#D2C7B7] line-clamp-3 leading-relaxed"
                >
                  {entry.kind === 'highlight' ? `«${entry.text}»` : entry.text}
                </p>
                {entry.note && (
                  <p className="text-xs text-[#7D6D5B] dark:text-[#9E9282]">{entry.note}</p>
                )}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
