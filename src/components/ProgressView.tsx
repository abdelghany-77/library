import {useMemo, useState} from 'react';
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
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(6);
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
  const goalLinePercent = Math.min(95, Math.round((dailyGoalMinutes / maxChartMinutes) * 100));
  const activeDay = last7Days[selectedDayIdx] || last7Days[6];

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

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (goalPercent / 100) * circumference;

  return (
    <div className="space-y-9 pb-6">
      <div className="space-y-1.5">
        <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
          تتبع تقدم القراءة
        </h1>
        <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
          يُحفظ موضع آخر صفحة تلقائياً عند كل تقليب، مع سجل يومي لوتيرة قراءتك بدون إنترنت.
        </p>
      </div>

      {/* Top Overview: Daily Goal Ring + KPI Strip & Interactive 7-Day Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Daily Reading Goal Card */}
        <section className="lg:col-span-5 surface-card rounded-3xl p-6 flex flex-col justify-between gap-6">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[var(--ink-primary)] flex items-center gap-2">
              <Target className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>هدف القراءة اليومي</span>
            </h2>
            <p className="text-xs text-[var(--ink-muted)] tabular-nums">
              {todayMinutes} دقيقة من {dailyGoalMinutes} دقيقة · {todayPages} صفحة اليوم
            </p>
          </div>

          <div className="flex items-center gap-6">
            <div className="relative h-28 w-28 shrink-0">
              <svg
                className="h-28 w-28 -rotate-90"
                viewBox="0 0 100 100"
                role="img"
                aria-label={`تم إنجاز ${goalPercent}% من هدف القراءة اليومي`}
              >
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="7.5"
                  className="text-[var(--surface-subtle)]"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="7.5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="text-[var(--accent-primary)] transition-all duration-500"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
                  {goalPercent}%
                </span>
                <span className="text-[11px] text-[var(--ink-muted)]">اليوم</span>
              </div>
            </div>

            <div className="flex-1 space-y-2.5">
              <p className="text-xs font-medium text-[var(--ink-secondary)]">اختر هدفك اليومي:</p>
              <div className="grid grid-cols-2 gap-2">
                {[15, 25, 45, 60].map((mins) => {
                  const active = dailyGoalMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeDailyGoal(mins)}
                      className={`min-h-[42px] rounded-xl text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--ink-primary)] text-[var(--surface-canvas)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {mins} دقيقة
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: 4 Metrics + Interactive 7-Day Activity Chart */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="surface-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--accent-primary)]">
                <span className="text-xs font-medium text-[var(--ink-muted)]">السلسلة</span>
                <Flame className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[var(--ink-primary)]">{streak}</p>
              <p className="text-[11px] text-[var(--ink-muted)]">يوم متتالي</p>
            </div>

            <div className="surface-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--status-verified)]">
                <span className="text-xs font-medium text-[var(--ink-muted)]">المكتمل</span>
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
                {totals.finishedCount}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                من أصل {books.length} كتاب
              </p>
            </div>

            <div className="surface-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--ink-muted)]">
                <span className="text-xs font-medium">وقت القراءة</span>
                <Clock className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
                {formatReadingDuration(totals.totalReadingSeconds)}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)]">إجمالي الجلسات</p>
            </div>

            <div className="surface-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--ink-muted)]">
                <span className="text-xs font-medium">الصفحات</span>
                <BookOpen className="h-4 w-4" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
                {totals.totalPagesReached}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)]">صفحة مقروءة</p>
            </div>
          </div>

          {/* Interactive 7-Day Activity Chart with Goal Line & Selected Day Readout */}
          <div className="surface-card flex-1 rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--ink-primary)]">
                نشاط القراءة خلال آخر 7 أيام
              </span>
              {activeDay && (
                <span className="text-[var(--ink-secondary)] tabular-nums font-medium">
                  {activeDay.isToday ? 'اليوم' : activeDay.label}: {activeDay.minutes} دقيقة ·{' '}
                  {activeDay.pages} صفحة
                </span>
              )}
            </div>

            <div className="relative h-32 pt-3">
              {/* Dashed daily-goal reference line */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[var(--accent-primary)]/40"
                style={{bottom: `${Math.max(18, goalLinePercent * 0.72 + 18)}%`}}
              />

              <div className="relative z-10 grid grid-cols-7 gap-2 items-end h-full">
                {last7Days.map((day, idx) => {
                  const heightPct = Math.max(8, Math.round((day.minutes / maxChartMinutes) * 100));
                  const isSelected = selectedDayIdx === idx;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedDayIdx(idx)}
                      onMouseEnter={() => setSelectedDayIdx(idx)}
                      aria-label={`${day.label}: ${day.minutes} دقيقة و ${day.pages} صفحة`}
                      aria-pressed={isSelected}
                      className="flex flex-col items-center gap-1.5 h-full justify-end group cursor-pointer rounded-lg"
                    >
                      <span className="text-[10px] text-[var(--ink-muted)] tabular-nums min-h-[14px]">
                        {day.minutes > 0 ? `${day.minutes}د` : ''}
                      </span>
                      <div className="w-full max-w-[32px] flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-md transition-all duration-200 ${
                            day.isToday
                              ? 'bg-[var(--accent-primary)]'
                              : day.minutes > 0
                                ? isSelected
                                  ? 'bg-[var(--accent-primary)]/80'
                                  : 'bg-[var(--accent-primary)]/45 group-hover:bg-[var(--accent-primary)]/70'
                                : 'bg-[var(--surface-subtle)] group-hover:bg-[var(--surface-hover)]'
                          }`}
                          style={{height: `${day.minutes > 0 ? heightPct : 10}%`}}
                        />
                      </div>
                      <span
                        className={`text-[11px] transition-colors ${
                          day.isToday || isSelected
                            ? 'font-bold text-[var(--accent-primary)]'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {day.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Book Exact Saved Last-Page Ledger */}
      <section className="space-y-3.5">
        <h2 className="font-arabic-book text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
          سجل آخر صفحة محفوظة لكل كتاب
        </h2>

        <div className="surface-card divide-y divide-[var(--border-hairline)] rounded-2xl overflow-hidden">
          {books.map((book) => {
            const pageNum = Math.min(book.totalPages, book.currentPage + 1);
            const remainingPages = Math.max(0, book.totalPages - pageNum);
            const estRemMins = Math.ceil(remainingPages * 1.1);
            const estDaysToFinish =
              remainingPages > 0 ? Math.max(1, Math.ceil(estRemMins / Math.max(5, dailyGoalMinutes))) : 0;

            return (
              <div
                key={book.id}
                className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 hover:bg-[var(--surface-subtle)]/65 transition-colors"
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
                        className="font-bold text-sm text-[var(--ink-primary)] truncate"
                      >
                        {book.title}
                      </p>
                      <span className="text-xs font-bold text-[var(--accent-primary)] tabular-nums shrink-0">
                        {book.progressPercent}%
                      </span>
                    </div>

                    <p className="text-xs text-[var(--ink-muted)] truncate tabular-nums">
                      الصفحة {pageNum} من {book.totalPages}
                      {book.currentChapterTitle ? ` · ${book.currentChapterTitle}` : ''} ·{' '}
                      {formatReadingDuration(book.readingSeconds)}
                      {estDaysToFinish > 0
                        ? ` · متوقع الإنهاء خلال ${estDaysToFinish} ${estDaysToFinish === 1 ? 'يوم' : 'أيام'}`
                        : ' · مكتمل'}
                    </p>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent-primary)]"
                        style={{width: `${book.progressPercent}%`}}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenBook(book)}
                  className="min-h-[42px] px-4 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-on)] text-[var(--ink-primary)] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {book.currentPage > 0 ? `أكمل من ص ${pageNum}` : 'ابدأ القراءة'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bookmarks & Highlights Editorial Notebook */}
      <section className="space-y-3.5">
        <h2 className="font-arabic-book text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
          دفتر العلامات والاقتباسات ({allNotes.length})
        </h2>

        {allNotes.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--border-strong)] p-9 text-center text-sm text-[var(--ink-muted)] leading-relaxed">
            العلامات المرجعية والاقتباسات التي تحفظها أثناء القراءة ستظهر هنا مرتبة للرجوع إليها بضغطة واحدة.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {allNotes.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onOpenBook(entry.book, entry.pageIndex)}
                className="surface-card-interactive text-right rounded-2xl p-4.5 space-y-2.5 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--ink-primary)] flex items-center gap-1.5 truncate">
                    {entry.kind === 'bookmark' ? (
                      <Bookmark className="h-3.5 w-3.5 text-[var(--status-danger)] shrink-0" />
                    ) : (
                      <Quote className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                    )}
                    <span className="truncate">{entry.book.title}</span>
                  </span>
                  <span className="text-[var(--ink-muted)] tabular-nums shrink-0">
                    ص {entry.pageIndex + 1}
                  </span>
                </div>
                <p
                  dir={entry.book.direction}
                  className={`${
                    entry.book.language === 'ar' ? 'font-arabic-book text-base' : 'font-english-book text-sm italic'
                  } text-[var(--ink-secondary)] line-clamp-3 leading-relaxed`}
                >
                  {entry.kind === 'highlight' ? `«${entry.text}»` : entry.text}
                </p>
                {entry.note && (
                  <p className="text-xs text-[var(--ink-muted)] pt-1 border-t border-[var(--border-hairline)]">
                    {entry.note}
                  </p>
                )}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
