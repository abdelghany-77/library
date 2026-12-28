import {Link} from 'react-router-dom';
import {BookMarked, Compass} from 'lucide-react';

export function NotFoundView() {
  return (
    <section className="mx-auto max-w-lg py-16 text-center space-y-5">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-[var(--accent-primary)]">
        <BookMarked className="h-7 w-7" strokeWidth={1.75} />
      </div>
      <div className="space-y-2">
        <p className="text-xs font-bold tracking-widest text-[var(--accent-primary)]">404</p>
        <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
          هذه الصفحة غير موجودة
        </h1>
        <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
          ربما تغيّر رابط الصفحة أو لم يعد الكتاب متاحاً على هذا المسار. يمكنك العودة إلى مكتبتك أو
          استكشاف كتب جديدة.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <Link
          to="/"
          className="min-h-[44px] px-5 rounded-xl bg-[var(--accent-primary)] hover:opacity-92 text-[var(--accent-on)] text-sm font-bold inline-flex items-center gap-2 transition-opacity"
        >
          <BookMarked className="h-4 w-4" />
          <span>العودة إلى مكتبتي</span>
        </Link>
        <Link
          to="/explore"
          className="min-h-[44px] px-5 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] border border-[var(--border-hairline)] text-[var(--ink-primary)] text-sm font-bold inline-flex items-center gap-2 transition-colors"
        >
          <Compass className="h-4 w-4 text-[var(--accent-primary)]" />
          <span>استكشاف الكتب</span>
        </Link>
      </div>
    </section>
  );
}
