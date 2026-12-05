import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useLanguage } from '../hooks/useLanguage';

export function PWAInstallButton({ fullWidth = false }: { fullWidth?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useLanguage();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => install()}
        className={`min-h-10 px-3.5 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer ${
          fullWidth ? 'w-full min-h-11' : ''
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{t('pwa.installApp')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`min-h-10 px-3 py-2 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-medium text-zinc-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
            fullWidth ? 'w-full min-h-11' : ''
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 text-orange-400 shrink-0" />
          <span>{t('pwa.installIos')}</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('pwa.iosTitle')}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#13151C] border border-white/10 p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-white">{t('pwa.iosTitle')}</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label={t('common.close')}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-sm text-zinc-300 list-decimal list-inside leading-relaxed">
                <li>{t('pwa.iosStep1')}</li>
                <li>{t('pwa.iosStep2')}</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-10 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-semibold text-white cursor-pointer"
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
