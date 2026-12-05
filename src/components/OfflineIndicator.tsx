import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useLanguage } from '../hooks/useLanguage';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 flex items-center gap-2 rounded-xl bg-amber-500/95 px-3.5 py-2 text-xs font-semibold text-zinc-950 shadow-xl border border-amber-300/40"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{t('pwa.offlineNotice')}</span>
    </div>
  );
}
