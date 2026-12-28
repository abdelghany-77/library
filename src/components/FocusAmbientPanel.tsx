import {
  CloudRain,
  Coffee,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {AMBIENT_SOUND_OPTIONS, type AmbientSoundId} from '../utils/ambientAudio';

interface FocusAmbientPanelProps {
  open: boolean;
  onClose: () => void;
  palette: {
    paperBg: string;
    ink: string;
    border: string;
    isDark: boolean;
  };
  // Focus timer state
  presetMinutes: number;
  remainingSeconds: number;
  timerRunning: boolean;
  onSelectPreset: (minutes: number) => void;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  // Ambient audio state
  ambientSound: AmbientSoundId;
  ambientVolume: number;
  onSelectSound: (sound: AmbientSoundId) => void;
  onChangeVolume: (vol: number) => void;
}

const TIMER_PRESETS = [15, 25, 45, 60];

export function formatFocusCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function FocusAmbientPanel({
  open,
  onClose,
  palette,
  presetMinutes,
  remainingSeconds,
  timerRunning,
  onSelectPreset,
  onToggleTimer,
  onResetTimer,
  ambientSound,
  ambientVolume,
  onSelectSound,
  onChangeVolume,
}: FocusAmbientPanelProps) {
  if (!open) return null;

  const totalPresetSeconds = Math.max(1, presetMinutes * 60);
  const progressRatio = Math.max(0, Math.min(1, 1 - remainingSeconds / totalPresetSeconds));

  const renderSoundIcon = (id: AmbientSoundId) => {
    switch (id) {
      case 'rain':
        return <CloudRain className="h-4 w-4" />;
      case 'fireplace':
        return <Flame className="h-4 w-4" />;
      case 'cafe':
        return <Coffee className="h-4 w-4" />;
      default:
        return <VolumeX className="h-4 w-4" />;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="وضع التركيز والأصوات المحيطة"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-fade-up w-full sm:max-w-md max-h-[86vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl p-5 space-y-5 shadow-2xl pb-safe"
        style={{
          backgroundColor: palette.isDark ? '#1B1714' : '#FAF5EB',
          color: palette.ink,
          border: `1px solid ${palette.border}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Timer className="h-4 w-4 text-[#C98A4B]" />
            <h3 className="font-arabic-book text-lg font-bold">وضع التركيز والأجواء الهادئة</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق لوحة التركيز"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Reading Focus Timer Card */}
        <div
          className="rounded-2xl p-4 space-y-4"
          style={{
            backgroundColor: palette.isDark ? 'rgba(255,255,255,0.04)' : 'rgba(36,28,22,0.045)',
            border: `1px solid ${palette.border}`,
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold opacity-80">مؤقّت جلسة القراءة</span>
            <span className="text-[11px] opacity-65 tabular-nums">
              {timerRunning ? 'الجلسة نشطة الآن' : 'اختر المدة وابدأ'}
            </span>
          </div>

          {/* Crisp Countdown Display */}
          <div className="text-center space-y-2.5">
            <p className="text-4xl font-bold tracking-wider tabular-nums font-english-book">
              {formatFocusCountdown(remainingSeconds)}
            </p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-[#C98A4B] transition-all duration-500"
                style={{width: `${Math.round(progressRatio * 100)}%`}}
              />
            </div>
          </div>

          {/* Duration Presets */}
          <div className="grid grid-cols-4 gap-1.5">
            {TIMER_PRESETS.map((mins) => {
              const active = presetMinutes === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => onSelectPreset(mins)}
                  className={`min-h-[38px] rounded-xl text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#9A5B25] text-[#FDF8F0]'
                      : palette.isDark
                        ? 'bg-white/8 hover:bg-white/14'
                        : 'bg-black/6 hover:bg-black/10'
                  }`}
                >
                  {mins} د
                </button>
              );
            })}
          </div>

          {/* Start / Pause + Reset */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTimer}
              className="flex-1 min-h-[44px] rounded-xl bg-[#9A5B25] hover:bg-[#844B1D] text-[#FDF8F0] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {timerRunning ? (
                <>
                  <Pause className="h-4 w-4" />
                  <span>إيقاف مؤقت</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>{remainingSeconds < totalPresetSeconds ? 'استئناف الجلسة' : 'ابدأ التركيز'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onResetTimer}
              aria-label="إعادة ضبط المؤقت"
              title="إعادة ضبط المؤقت"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                palette.isDark ? 'bg-white/8 hover:bg-white/14' : 'bg-black/6 hover:bg-black/12'
              }`}
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Ambient Soundscapes Selector */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold opacity-85">الأصوات المحيطة الهادئة</span>
            <span className="text-[11px] opacity-60">تعمل بدون إنترنت</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {AMBIENT_SOUND_OPTIONS.map((opt) => {
              const active = ambientSound === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectSound(opt.id)}
                  className={`min-h-[58px] rounded-xl p-3 text-right flex items-center gap-2.5 transition-all cursor-pointer border ${
                    active
                      ? 'border-[#C98A4B] bg-[#C98A4B]/16'
                      : palette.isDark
                        ? 'border-white/10 bg-white/4 hover:bg-white/8'
                        : 'border-black/10 bg-black/3 hover:bg-black/6'
                  }`}
                >
                  <span
                    className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                      active
                        ? 'bg-[#9A5B25] text-[#FDF8F0]'
                        : palette.isDark
                          ? 'bg-white/10'
                          : 'bg-black/8'
                    }`}
                  >
                    {renderSoundIcon(opt.id)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{opt.label}</p>
                    <p className="text-[10px] opacity-65 truncate">{opt.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Smooth Volume Slider */}
          {ambientSound !== 'off' && (
            <div className="flex items-center gap-3 pt-1">
              <Volume2 className="h-4 w-4 text-[#C98A4B] shrink-0" />
              <input
                type="range"
                aria-label="مستوى الصوت المحيط"
                min={10}
                max={100}
                step={5}
                value={Math.round(ambientVolume * 100)}
                onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                className="flex-1 accent-[#9A5B25] cursor-pointer"
              />
              <span className="text-xs font-bold tabular-nums w-9 text-left">
                {Math.round(ambientVolume * 100)}%
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
