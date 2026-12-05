import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { translate } from '../i18n/translations';
import { isValidLanguageCode, type LanguageCode } from '../utils/validation';

interface State {
  hasError: boolean;
  message: string;
}

interface Props {
  children: React.ReactNode;
  inline?: boolean;
  resetKey?: string;
}

function getSafeLang(): LanguageCode {
  try {
    const saved = window.localStorage.getItem('callfoxy_lang');
    if (isValidLanguageCode(saved)) return saved;
  } catch {
    // ignore
  }
  return 'en';
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('CallFoxy crash:', error, info?.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.hasError && prev.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      const lang = getSafeLang();
      return (
        <div
          className={`${this.props.inline ? 'min-h-[60vh]' : 'min-h-dvh'} bg-[#0B0C10] text-[#F4F5F7] flex items-center justify-center p-6`}
        >
          <div className="max-w-md w-full bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-semibold">{translate(lang, 'app.errorTitle')}</h1>
            </div>
            <p className="text-sm text-zinc-400 break-words">{this.state.message}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl callfoxy-gradient text-white text-sm font-medium cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                {translate(lang, 'app.errorRetry')}
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1A1D26] border border-white/10 text-white text-sm font-medium cursor-pointer"
              >
                {translate(lang, 'app.errorReload')}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
