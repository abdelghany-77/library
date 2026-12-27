import {useState} from 'react';
import {Download, Share, Smartphone, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import waraqLogo from '../assets/images/waraq_app_logo_1798379620879.jpg';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export function PWAInstallButton({variant = 'compact'}: PWAInstallButtonProps) {
  const {isNative, isInstalled, isIOS, canPrompt, canInstall, promptInstall} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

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
          className="min-h-[40px] px-3 rounded-xl bg-[#9A5B25] hover:bg-[#824B1D] text-[#FAF4EA] text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          <span>تثبيت</span>
        </button>
      ) : (
        <section className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src={waraqLogo}
                alt="أيقونة تطبيق وَرَق"
                className="h-14 w-14 rounded-2xl object-cover shadow-md border border-[#C98A4B]/40 shrink-0"
              />
              <div className="space-y-0.5">
                <h2 className="text-base font-bold text-[#241C16] dark:text-[#F4ECE0]">
                  تثبيت «وَرَق» على شاشة هاتفك
                </h2>
                <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282] leading-relaxed">
                  أضف التطبيق إلى الشاشة الرئيسية بأيقونته الخاصة لفتحه بملء الشاشة والقراءة بدون إنترنت.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="min-h-[44px] px-4 rounded-xl bg-[#9A5B25] hover:bg-[#824B1D] text-[#FAF4EA] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#FAF6EE] dark:bg-[#1B1815] border border-[#DDD1BC] dark:border-[#2E2924] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={waraqLogo}
                  alt="شعار وَرَق"
                  className="h-11 w-11 rounded-xl object-cover border border-[#C98A4B]/40"
                />
                <div>
                  <h3 className="font-arabic-book text-lg font-bold text-[#241C16] dark:text-[#F4ECE0]">
                    تثبيت تطبيق وَرَق
                  </h3>
                  <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282]">
                    {isIOS ? 'لأجهزة iPhone و iPad (متصفح Safari)' : 'لأجهزة Android والمتصفحات الحديثة'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#6C5D4E] dark:text-[#9E9282] hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-[#241C16] dark:text-[#DFD6C7] leading-relaxed list-decimal list-inside">
                <li>
                  اضغط على زر المشاركة <Share className="inline h-4 w-4 mx-1 text-[#9A5B25] dark:text-[#C98A4B]" /> في شريط Safari السفلي.
                </li>
                <li>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
                <li>اضغط «إضافة» ليظهر تطبيق وَرَق بأيقونته الخاصة على هاتفك.</li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-[#241C16] dark:text-[#DFD6C7] leading-relaxed list-decimal list-inside">
                <li>افتح قائمة المتصفح (النقاط الثلاث أعلى المتصفح).</li>
                <li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
                <li>سيظهر «وَرَق» بأيقونته الذهبية على شاشة هاتفك ويعمل بدون إنترنت.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#241C16] dark:bg-[#DFD6C7] text-[#F6F0E4] dark:text-[#141210] text-sm font-bold"
            >
              حسناً
            </button>
          </div>
        </div>
      )}
    </>
  );
}
