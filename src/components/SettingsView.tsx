import {useState} from 'react';
import {
  Check,
  Download,
  FolderPlus,
  Moon,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type {ReaderSettings, ReaderTheme} from '../types/book';
import {exportProgressBackup, importProgressBackup} from '../services/storage';
import {PWAInstallButton} from './PWAInstallButton';

interface SettingsViewProps {
  appNightMode: boolean;
  onToggleAppNightMode: (next: boolean) => void;
  readerSettings: ReaderSettings;
  onUpdateReaderSettings: (patch: Partial<ReaderSettings>) => void;
  shelves: string[];
  onAddShelf: (name: string) => void;
  onRemoveShelf: (name: string) => void;
  onBackupRestored: () => Promise<void>;
}

export function SettingsView({
  appNightMode,
  onToggleAppNightMode,
  readerSettings,
  onUpdateReaderSettings,
  shelves,
  onAddShelf,
  onRemoveShelf,
  onBackupRestored,
}: SettingsViewProps) {
  const [newShelf, setNewShelf] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleAddShelf = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShelf.trim()) return;
    onAddShelf(newShelf.trim());
    setNewShelf('');
  };

  const handleExport = async () => {
    const payload = await exportProgressBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `waraq-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('تم تنزيل نسخة احتياطية من تقدمك وعلاماتك وأرففك بنجاح.');
    setTimeout(() => setStatusMessage(null), 3500);
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const count = await importProgressBackup(parsed);
      await onBackupRestored();
      setStatusMessage(`تمت استعادة الإعدادات وتقدم القراءة لـ ${count} كتاب بنجاح.`);
      setTimeout(() => setStatusMessage(null), 4000);
    } catch {
      setStatusMessage('تعذر قراءة ملف النسخة الاحتياطية. تأكد أنه ملف JSON من تطبيق وَرَق.');
    }
  };

  return (
    <div className="space-y-8 pb-6 max-w-3xl">
      <div className="space-y-1.5">
        <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
          المظهر وإعدادات المكتبة
        </h1>
        <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
          تحكّم في مظهر المكتبة والقراءة الليلية، ونظّم أرففك الشخصية، واحتفظ بنسخة احتياطية محلية من تقدمك.
        </p>
      </div>

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up rounded-2xl bg-[var(--status-verified-soft)] border border-[var(--status-verified)]/30 px-4 py-3 text-sm font-medium text-[var(--status-verified)] flex items-center gap-2"
        >
          <Check className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Install on Phone (PWA Add to Home Screen with Waraq Icon) */}
      <PWAInstallButton variant="card" />

      {/* Theme & Reading Paper Preferences */}
      <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[var(--ink-primary)]">الوضع الليلي للمكتبة</h2>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              يبدّل واجهة المكتبة بين الورق الكريمي الدافئ والوضع الليلي الفحمي المريح للعين.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={appNightMode}
            onClick={() => onToggleAppNightMode(!appNightMode)}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] border border-[var(--border-hairline)] text-xs font-bold text-[var(--ink-primary)] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {appNightMode ? (
              <>
                <Moon className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>ليلي مفعّل</span>
              </>
            ) : (
              <>
                <Sun className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>نهاري كريمي</span>
              </>
            )}
          </button>
        </div>

        <div className="pt-5 border-t border-[var(--border-hairline)] space-y-3">
          <p className="text-xs font-bold text-[var(--ink-secondary)]">
            ورق القراءة الافتراضي داخل الكتاب
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                {id: 'cream', label: 'ورق كريمي', bg: '#F8F2E4', fg: '#241C16'},
                {id: 'sepia', label: 'ورق عتيق', bg: '#EFE3CA', fg: '#2E2218'},
                {id: 'night', label: 'ليلي دافئ', bg: '#191613', fg: '#DDD3C4'},
                {id: 'oled', label: 'ليلي OLED', bg: '#090908', fg: '#C9BFAF'},
              ] as Array<{id: ReaderTheme; label: string; bg: string; fg: string}>
            ).map((opt) => {
              const selected = readerSettings.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onUpdateReaderSettings({theme: opt.id})}
                  style={{backgroundColor: opt.bg, color: opt.fg}}
                  className={`min-h-[52px] px-3 rounded-xl text-xs font-bold border-2 inline-flex items-center justify-center gap-1.5 transition-transform cursor-pointer ${
                    selected
                      ? 'border-[var(--accent-primary)] scale-[1.01] shadow-xs'
                      : 'border-black/15 hover:border-black/30'
                  }`}
                >
                  {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Custom Shelves Management */}
      <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[var(--ink-primary)]">إدارة الأرفف الشخصية</h2>
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            نظّم كتبك في أرفف مخصصة مثل: أدب وروايات، فكر وفلسفة، تاريخ، أو تطوير الذات — وتظهر تلقائياً في المكتبة ثلاثية الأبعاد.
          </p>
        </div>

        <form onSubmit={handleAddShelf} className="flex gap-2.5">
          <label htmlFor="new-shelf-input" className="sr-only">
            اسم الرف الجديد
          </label>
          <input
            id="new-shelf-input"
            type="text"
            value={newShelf}
            onChange={(e) => setNewShelf(e.target.value)}
            placeholder="أضف رفاً جديداً..."
            className="flex-1 min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" />
            <span>إضافة</span>
          </button>
        </form>

        <div className="divide-y divide-[var(--border-hairline)]">
          {shelves.map((shelf) => (
            <div key={shelf} className="flex items-center justify-between py-2.5">
              <span className="text-sm font-medium text-[var(--ink-primary)]">{shelf}</span>
              {shelves.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveShelf(shelf)}
                  aria-label={`حذف رف ${shelf}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--ink-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] transition-colors cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Offline Backup & Restore */}
      <section className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[var(--ink-primary)]">النسخ الاحتياطي المحلي</h2>
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            جميع بياناتك محفوظة محلياً داخل جهازك. يمكنك تصدير سجل تقدمك وعلاماتك كملف JSON واستعادته متى شئت.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--ink-primary)] hover:opacity-92 text-[var(--surface-canvas)] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap transition-opacity cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>تصدير التقدم والعلامات (JSON)</span>
          </button>

          <label className="min-h-[44px] px-5 rounded-xl border border-[var(--border-strong)] text-xs font-bold text-[var(--ink-primary)] inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap">
            <Upload className="h-4 w-4" />
            <span>استعادة نسخة احتياطية</span>
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                void handleImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </section>
    </div>
  );
}
