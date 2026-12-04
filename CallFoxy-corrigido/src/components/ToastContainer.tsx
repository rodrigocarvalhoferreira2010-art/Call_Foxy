import { X, CheckCircle2, AlertCircle, Info, AlertTriangle } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';

export function ToastContainer() {
  const { toasts, dismissToast } = useCallFoxy();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-20 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'error'
              ? AlertCircle
              : toast.tone === 'warning'
                ? AlertTriangle
                : Info;
        const toneColor =
          toast.tone === 'success'
            ? 'text-emerald-400'
            : toast.tone === 'error'
              ? 'text-rose-400'
              : toast.tone === 'warning'
                ? 'text-amber-400'
                : 'text-orange-400';

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 bg-[#1A1D26] border border-white/10 rounded-xl px-4 py-3 shadow-xl text-sm text-zinc-100"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${toneColor}`} />
            <p className="flex-1 leading-snug">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="text-zinc-400 hover:text-white transition-colors p-0.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
