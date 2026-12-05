import React, { useState } from 'react';
import { ArrowRight, Globe, KeyRound, Mail, UserCheck } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';
import { isNativeCapacitor } from '../config/api';
import { isStandaloneOrMobileWebView } from '../firebase';
import { resolveAuthErrorTranslationKey } from '../utils/authErrors';
import { PWAInstallButton } from './PWAInstallButton';
import type { LanguageCode } from '../utils/validation';

export function AuthView() {
  const { enterAsGuest, loginWithGoogle, loginWithEmail, registerWithEmail } = useCallFoxy();
  const { language, languages, setLanguage, t } = useLanguage();
  const [mode, setMode] = useState<'guest' | 'google' | 'email'>('guest');
  const [emailAction, setEmailAction] = useState<'signin' | 'register'>('signin');
  const [guestName, setGuestName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (guestName.trim().length < 2) {
      setError(t('auth.guestMinLen'));
      return;
    }
    setSubmitting(true);
    try {
      await enterAsGuest(guestName.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start guest session.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      const key = resolveAuthErrorTranslationKey(err);
      if (key) {
        setError(t(key));
      } else {
        setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (emailAction === 'signin') {
        await loginWithEmail(email.trim(), password);
      } else {
        const trimmedName = regUsername.trim();
        if (trimmedName.length === 1) {
          setError(t('auth.guestMinLen'));
          setSubmitting(false);
          return;
        }
        await registerWithEmail(email.trim(), password, trimmedName || undefined);
      }
    } catch (err) {
      const key = resolveAuthErrorTranslationKey(err);
      if (key) {
        setError(t(key));
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0B0C10] text-[#F4F5F7] flex flex-col">
      <header className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img
            src="/src/assets/images/callfoxy_brand_emblem_1796410113687.jpg"
            alt="CallFoxy emblem"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-xl object-cover border border-white/10"
          />
          <span className="font-display text-xl font-bold tracking-tight text-white">CallFoxy</span>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-4">
          <span className="text-xs text-zinc-400 hidden md:inline">{t('auth.tagline')}</span>
          <PWAInstallButton />
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#13151C] border border-white/8">
            <Globe className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <select
              aria-label={t('nav.language')}
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="bg-transparent text-xs font-semibold text-zinc-200 focus:outline-none cursor-pointer"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-[#13151C] text-white">
                  {lang.shortLabel}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pb-10 pt-2 sm:pt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-stretch">
        {/* Left Visual Hero */}
        <section className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-white/8 bg-[#13151C] min-h-[300px] sm:min-h-[380px] flex flex-col justify-end">
          <img
            src="/src/assets/images/hero_studio_backdrop_1796410114431.jpg"
            alt="CallFoxy dark acoustic communication studio"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-75"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/65 to-[#0B0C10]/20" />
          <div className="relative z-10 p-6 sm:p-10 space-y-3 sm:space-y-4 max-w-2xl">
            <p className="text-xs font-medium tracking-wide text-orange-300">{t('auth.badge')}</p>
            <h1 className="font-display text-2xl sm:text-5xl font-bold tracking-tight text-white text-balance leading-[1.1]">
              {t('auth.heroTitleStart')}{' '}
              <span className="callfoxy-gradient-text">{t('auth.heroTitleHighlight')}</span>{' '}
              {t('auth.heroTitleEnd')}
            </h1>
            <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
              {t('auth.heroDesc')}
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              <span>{t('auth.featWebrtc')}</span>
              <span aria-hidden="true">·</span>
              <span>{t('auth.featEffects')}</span>
              <span aria-hidden="true">·</span>
              <span>{t('auth.featMod')}</span>
            </div>
          </div>
        </section>

        {/* Right Entry Card */}
        <section className="lg:col-span-5 bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-8 flex flex-col justify-center">
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">{t('auth.enterTitle')}</h2>
              <p className="text-sm text-zinc-400 mt-1">{t('auth.enterDesc')}</p>
            </div>

            <div role="tablist" aria-label="Authentication methods" className="grid grid-cols-3 gap-1 p-1 bg-[#0B0C10] rounded-xl border border-white/8">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'guest'}
                onClick={() => { setMode('guest'); setError(''); }}
                className={`min-h-10 py-2 px-2 sm:px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'guest' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t('auth.tabGuest')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'google'}
                onClick={() => { setMode('google'); setError(''); }}
                className={`min-h-10 py-2 px-2 sm:px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'google' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t('auth.tabGoogle')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'email'}
                onClick={() => { setMode('email'); setError(''); }}
                className={`min-h-10 py-2 px-2 sm:px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'email' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t('auth.tabEmail')}
              </button>
            </div>

            {error && (
              <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
                {error}
              </div>
            )}

            {mode === 'guest' && (
              <form onSubmit={handleGuestSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="guest-username" className="block text-xs font-medium text-zinc-300">
                    {t('auth.guestUsername')}
                  </label>
                  <input
                    id="guest-username"
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder={t('auth.guestPlaceholder')}
                    maxLength={32}
                    required
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">{t('auth.guestInfo')}</p>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-11 py-2.5 px-4 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{submitting ? t('auth.guestCreating') : t('auth.guestContinue')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {mode === 'google' && (
              <div className="space-y-4">
                <p className="text-sm text-zinc-400 leading-relaxed">{t('auth.googleDesc')}</p>
                {isNativeCapacitor() ? (
                  <p className="text-xs text-orange-200/90 bg-orange-500/10 border border-orange-500/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
                    {t('auth.googleNativeNotice')}
                  </p>
                ) : isStandaloneOrMobileWebView() ? (
                  <p className="text-xs text-orange-200/90 bg-orange-500/10 border border-orange-500/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
                    {t('auth.googleRedirectNotice')}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={submitting}
                  className="w-full min-h-11 py-2.5 px-4 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{submitting ? t('auth.googleSigningIn') : t('auth.googleBtn')}</span>
                </button>
              </div>
            )}

            {mode === 'email' && (
              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-zinc-400">
                    {emailAction === 'signin' ? t('auth.emailSignInTitle') : t('auth.emailRegisterTitle')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailAction((a) => (a === 'signin' ? 'register' : 'signin'));
                      setError('');
                    }}
                    className="text-orange-400 hover:text-orange-300 font-medium cursor-pointer shrink-0"
                  >
                    {emailAction === 'signin' ? t('auth.emailSwitchCreate') : t('auth.emailSwitchSignIn')}
                  </button>
                </div>

                {emailAction === 'register' && (
                  <div className="space-y-1.5">
                    <label htmlFor="reg-username" className="block text-xs font-medium text-zinc-300">
                      {t('auth.username')}
                    </label>
                    <input
                      id="reg-username"
                      type="text"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder={t('auth.usernameOptionalPlaceholder')}
                      maxLength={32}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-300">
                    {t('auth.emailAddress')}
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-300">
                    {t('auth.password')}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder')}
                    minLength={6}
                    required
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-11 py-2.5 px-4 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                  <span>
                    {submitting
                      ? t('auth.submitting')
                      : emailAction === 'signin'
                        ? t('auth.signIn')
                        : t('auth.createAccount')}
                  </span>
                </button>
              </form>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
