import {useState} from 'react';
import {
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
      <div className="space-y-1">
        <h1 className="font-arabic-book text-2xl sm:text-3xl font-bold text-[#241C16] dark:text-[#F4ECE0]">
          المظهر وإعدادات المكتبة
        </h1>
        <p className="text-sm text-[#6C5D4E] dark:text-[#9E9282]">
          تحكّم في مظهر المكتبة والقراءة الليلية، ونظّم أرففك الشخصية، واحتفظ بنسخة احتياطية محلية من تقدمك.
        </p>
      </div>

      {statusMessage && (
        <div className="rounded-xl bg-[#2B4B34]/12 dark:bg-[#3A6B49]/25 border border-[#2B4B34]/30 px-4 py-3 text-sm font-medium text-[#1E3B26] dark:text-[#AEE2BC]">
          {statusMessage}
        </div>
      )}

      {/* Install on Phone (PWA Add to Home Screen with Waraq Icon) */}
      <PWAInstallButton variant="card" />

      {/* Theme & Night Mode Preferences */}
      <section className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-5 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-[#241C16] dark:text-[#F4ECE0]">
              الوضع الليلي للمكتبة
            </h2>
            <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282]">
              يبدّل واجهة المكتبة بين الورق الكريمي الدافئ والوضع الليلي الفحمي المريح للعين.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onToggleAppNightMode(!appNightMode)}
            className="min-h-[44px] px-4 rounded-xl bg-[#EDE4D3] dark:bg-[#28231E] text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            {appNightMode ? (
              <>
                <Moon className="h-4 w-4 text-[#C98A4B]" />
                <span>ليلي مفعّل</span>
              </>
            ) : (
              <>
                <Sun className="h-4 w-4 text-[#9A5B25]" />
                <span>نهاري كريمي</span>
              </>
            )}
          </button>
        </div>

        <div className="pt-4 border-t border-[#DDD1BC] dark:border-[#2E2924] space-y-3">
          <p className="text-xs font-bold text-[#6C5D4E] dark:text-[#9E9282]">
            ورق القراءة الافتراضي داخل الكتاب
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                {id: 'cream', label: 'ورق كريمي', bg: '#F8F2E4', fg: '#241C16'},
                {id: 'sepia', label: 'ورق عتيق', bg: '#EFE3CA', fg: '#2E2218'},
                {id: 'night', label: 'ليلي دافئ', bg: '#191613', fg: '#DDD3C4'},
                {id: 'oled', label: 'ليلي OLED', bg: '#090908', fg: '#C9BFAF'},
              ] as Array<{id: ReaderTheme; label: string; bg: string; fg: string}>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateReaderSettings({theme: opt.id})}
                style={{backgroundColor: opt.bg, color: opt.fg}}
                className={`min-h-[48px] rounded-xl text-xs font-bold border-2 transition-all ${
                  readerSettings.theme === opt.id
                    ? 'border-[#9A5B25] dark:border-[#C98A4B] scale-[1.01]'
                    : 'border-black/15'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Custom Shelves Management */}
      <section className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-5 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-bold text-[#241C16] dark:text-[#F4ECE0]">
            إدارة الأرفف الشخصية
          </h2>
          <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282]">
            نظّم كتبك في أرفف مخصصة مثل: أدب وروايات، فكر وفلسفة، تاريخ، أو تطوير الذات — وتظهر تلقائياً في المكتبة ثلاثية الأبعاد.
          </p>
        </div>

        <form onSubmit={handleAddShelf} className="flex gap-2">
          <input
            type="text"
            value={newShelf}
            onChange={(e) => setNewShelf(e.target.value)}
            placeholder="أضف رفاً جديداً..."
            className="flex-1 min-h-[44px] rounded-xl border border-[#CFC0A8] dark:border-[#3A332C] bg-[#F6F0E4] dark:bg-[#141210] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A5B25]/40"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-[#9A5B25] text-[#FAF4EA] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FolderPlus className="h-4 w-4" />
            <span>إضافة</span>
          </button>
        </form>

        <div className="divide-y divide-[#E5DAC6] dark:divide-[#2A2520]">
          {shelves.map((shelf) => (
            <div key={shelf} className="flex items-center justify-between py-2.5">
              <span className="text-sm font-medium">{shelf}</span>
              {shelves.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveShelf(shelf)}
                  aria-label={`حذف رف ${shelf}`}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#7D6D5B] hover:text-[#8F2D2D] hover:bg-[#8F2D2D]/10 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Offline Backup & Restore */}
      <section className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-5 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-bold text-[#241C16] dark:text-[#F4ECE0]">
            النسخ الاحتياطي المحلي
          </h2>
          <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282]">
            جميع بياناتك محفوظة محلياً داخل جهازك. يمكنك تصدير سجل تقدمك وعلاماتك كملف JSON واستعادته متى شئت.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="min-h-[44px] px-4 rounded-xl bg-[#241C16] dark:bg-[#DFD6C7] text-[#F6F0E4] dark:text-[#141210] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>تصدير التقدم والعلامات (JSON)</span>
          </button>

          <label className="min-h-[44px] px-4 rounded-xl border border-[#CFC0A8] dark:border-[#3A332C] text-xs font-bold inline-flex items-center gap-2 cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors whitespace-nowrap">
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
