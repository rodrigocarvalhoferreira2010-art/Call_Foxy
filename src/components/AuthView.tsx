import React, { useState } from 'react';
import { ArrowRight, KeyRound, Mail, UserCheck } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';

export function AuthView() {
  const { enterAsGuest, loginWithGoogle, loginWithEmail, registerWithEmail } = useCallFoxy();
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
      setError('Enter a temporary username (at least 2 characters).');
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
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Sign-in popup was closed before completing.');
      } else {
        setError(msg);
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
        if (regUsername.trim().length < 2) {
          setError('Username must be at least 2 characters.');
          setSubmitting(false);
          return;
        }
        await registerWithEmail(email.trim(), password, regUsername.trim());
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not yet enabled in the Firebase Console. Use Google Sign-In or Guest Access, or enable Email/Password under Firebase Console > Authentication > Sign-in method.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0C10] text-[#F4F5F7] flex flex-col">
      <header className="max-w-[1440px] w-full mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img
            src="/src/assets/images/callfoxy_brand_emblem_1796410113687.jpg"
            alt="CallFoxy emblem"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-xl object-cover border border-white/10"
          />
          <span className="font-display text-xl font-bold tracking-tight text-white">CallFoxy</span>
        </div>
        <span className="text-xs text-zinc-400 hidden sm:inline">
          Voice, Video, Screen Sharing & Soundboard Rooms
        </span>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 pb-12 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Visual Hero */}
        <section className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-white/8 bg-[#13151C] min-h-[380px] flex flex-col justify-end">
          <img
            src="/src/assets/images/hero_studio_backdrop_1796410114431.jpg"
            alt="CallFoxy dark acoustic communication studio"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-75"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/65 to-[#0B0C10]/20" />
          <div className="relative z-10 p-8 sm:p-10 space-y-4 max-w-2xl">
            <p className="text-xs font-medium tracking-wide text-orange-300">
              Real-Time WebRTC Communication
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white text-balance leading-[1.1]">
              Drop into <span className="callfoxy-gradient-text">crisp voice & video rooms</span> in seconds.
            </h1>
            <p className="text-base text-zinc-300 leading-relaxed max-w-xl">
              Launch public hangouts or invite-only spaces with peer-to-peer audio, HD camera streams, screen sharing, real-time chat, host moderation, and a shared soundboard.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              <span>Mesh WebRTC Calls</span>
              <span aria-hidden="true">·</span>
              <span>Voice & Video Effects</span>
              <span aria-hidden="true">·</span>
              <span>Server-Enforced Host Moderation</span>
            </div>
          </div>
        </section>

        {/* Right Entry Card */}
        <section className="lg:col-span-5 bg-[#13151C] border border-white/8 rounded-2xl p-6 sm:p-8 flex flex-col justify-center">
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Enter CallFoxy</h2>
              <p className="text-sm text-zinc-400 mt-1">
                Join immediately as a guest or sign in to keep a permanent profile.
              </p>
            </div>

            {/* Segmented Mode Selector */}
            <div role="tablist" aria-label="Authentication methods" className="grid grid-cols-3 gap-1 p-1 bg-[#0B0C10] rounded-xl border border-white/8">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'guest'}
                onClick={() => { setMode('guest'); setError(''); }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'guest' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Guest Access
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'google'}
                onClick={() => { setMode('google'); setError(''); }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'google' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Google Sign-In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'email'}
                onClick={() => { setMode('email'); setError(''); }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'email' ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Email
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
                    Temporary Username
                  </label>
                  <input
                    id="guest-username"
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="e.g. AlexFox"
                    maxLength={32}
                    required
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Guest accounts receive a temporary identity badge, can join public or invite-only rooms, and can upgrade to a Google account anytime.
                </p>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{submitting ? 'Creating guest identity...' : 'Continue as Guest'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {mode === 'google' && (
              <div className="space-y-4">
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Sign in with Google via Firebase Authentication to save your permanent profile, avatar, preferences, and hosted rooms across sessions.
                </p>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{submitting ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              </div>
            )}

            {mode === 'email' && (
              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">
                    {emailAction === 'signin' ? 'Sign in with existing account' : 'Create a new registered account'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailAction((a) => (a === 'signin' ? 'register' : 'signin'));
                      setError('');
                    }}
                    className="text-orange-400 hover:text-orange-300 font-medium cursor-pointer"
                  >
                    {emailAction === 'signin' ? 'Create account' : 'Have an account?'}
                  </button>
                </div>

                {emailAction === 'register' && (
                  <div className="space-y-1.5">
                    <label htmlFor="reg-username" className="block text-xs font-medium text-zinc-300">
                      Username
                    </label>
                    <input
                      id="reg-username"
                      type="text"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="Your display name"
                      maxLength={32}
                      required
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-300">
                    Email Address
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
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    required
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Submitting...'
                      : emailAction === 'signin'
                        ? 'Sign In'
                        : 'Create Account'}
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
