import {useEffect, useState} from 'react';
import {Download, Share, Smartphone, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import waraqLogo from '../assets/images/waraq_app_logo_1798379620879.jpg';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export function PWAInstallButton({variant = 'compact'}: PWAInstallButtonProps) {
  const {isNative, isInstalled, isIOS, canPrompt, canInstall, promptInstall} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  // Never show when already running as Capacitor APK or installed standalone PWA
  if (isNative || isInstalled) return null;

  // Compact header button only appears when browser supports direct prompt or iOS Safari
  if (variant === 'compact' && !canInstall) return null;

  const handleInstallClick = async () => {
    if (canPrompt) {
      await promptInstall();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="min-h-[40px] px-3.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span>تثبيت</span>
        </button>
      ) : (
        <section className="surface-card rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <img
                src={waraqLogo}
                alt="أيقونة تطبيق وَرَق"
                className="h-14 w-14 rounded-2xl object-cover shadow-md ring-1 ring-[var(--accent-primary)]/40 shrink-0"
              />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--ink-primary)]">
                  تثبيت «وَرَق» على شاشة هاتفك
                </h2>
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed max-w-md">
                  أضف التطبيق إلى الشاشة الرئيسية بأيقونته الخاصة لفتحه بملء الشاشة والقراءة بدون إنترنت.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Smartphone className="h-4 w-4" />
              <span>{canPrompt ? 'تثبيت التطبيق الآن' : 'طريقة التثبيت على الهاتف'}</span>
            </button>
          </div>
        </section>
      )}

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تثبيت تطبيق وَرَق على الهاتف"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="animate-fade-up w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-hairline)] p-6 space-y-5"
            style={{boxShadow: 'var(--shadow-sheet)'}}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={waraqLogo}
                  alt="شعار وَرَق"
                  className="h-11 w-11 rounded-xl object-cover ring-1 ring-[var(--accent-primary)]/40"
                />
                <div>
                  <h3 className="font-arabic-book text-lg font-bold text-[var(--ink-primary)]">
                    تثبيت تطبيق وَرَق
                  </h3>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {isIOS ? 'لأجهزة iPhone و iPad (متصفح Safari)' : 'لأجهزة Android والمتصفحات الحديثة'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-[var(--ink-secondary)] leading-relaxed list-decimal list-inside">
                <li>
                  اضغط على زر المشاركة{' '}
                  <Share className="inline h-4 w-4 mx-1 text-[var(--accent-primary)]" /> في شريط Safari السفلي.
                </li>
                <li>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
                <li>اضغط «إضافة» ليظهر تطبيق وَرَق بأيقونته الخاصة على هاتفك.</li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-[var(--ink-secondary)] leading-relaxed list-decimal list-inside">
                <li>افتح قائمة المتصفح (النقاط الثلاث أعلى المتصفح).</li>
                <li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
                <li>سيظهر «وَرَق» بأيقونته الذهبية على شاشة هاتفك ويعمل بدون إنترنت.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[var(--ink-primary)] text-[var(--surface-canvas)] text-sm font-bold hover:opacity-92 transition-opacity cursor-pointer"
            >
              حسناً
            </button>
          </div>
        </div>
      )}
    </>
  );
}
