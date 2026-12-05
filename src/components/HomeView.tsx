import React, { useState } from 'react';
import { ArrowRight, KeyRound, Lock, Plus, Users, Wifi, WifiOff } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';

export function HomeView() {
  const { user, rooms, wsStatus, setActiveSection, joinRoom, loginWithGoogle, pushToast } = useCallFoxy();
  const { t } = useLanguage();
  const [inviteCode, setInviteCode] = useState('');
  const [joiningByCode, setJoiningByCode] = useState(false);

  if (!user) return null;

  const handleQuickInviteJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCode.trim().toUpperCase();
    if (!cleaned) {
      pushToast('error', t('home.inviteRequired'));
      return;
    }
    setJoiningByCode(true);
    try {
      await joinRoom({ inviteCode: cleaned });
    } finally {
      setJoiningByCode(false);
    }
  };

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
      {/* Top Hero Welcome */}
      <section className="bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          <img
            src={user.avatarUrl || '/src/assets/images/avatar_fox_orange_1796410113166.jpg'}
            alt={`${user.username} avatar`}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover border border-white/10 shrink-0"
          />
          <div className="space-y-1 min-w-0">
            <h1 className="font-display text-xl sm:text-3xl font-bold text-white tracking-tight truncate">
              {t('home.welcome', { name: user.username })}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
              <span>{user.isGuest ? t('home.guestAccount') : t('home.registeredAccount')}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                {wsStatus === 'connected' ? (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">{t('home.signalingConnected')}</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-amber-300">
                      {wsStatus === 'connecting' ? t('home.connecting') : t('home.disconnected')}
                    </span>
                  </>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {user.isGuest && (
            <button
              type="button"
              onClick={() =>
                loginWithGoogle().catch((e) => {
                  const msg = e instanceof Error ? e.message : '';
                  if (msg === 'GOOGLE_POPUP_BLOCKED' || msg.includes('popup-blocked')) {
                    pushToast('warning', t('auth.googlePopupBlocked'));
                  } else if (msg === 'GOOGLE_REDIRECT_FAILED') {
                    pushToast('warning', t('auth.googleRedirectFailed'));
                  } else {
                    pushToast('error', msg || 'Upgrade failed');
                  }
                })
              }
              className="min-h-10 px-4 py-2 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              {t('home.upgradeGuest')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveSection('social')}
            className="min-h-10 px-4 py-2 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-sm font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            {t('home.openSocial')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('browse')}
            className="min-h-10 px-4 py-2 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-sm font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            {t('nav.browse')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('create')}
            className="min-h-10 px-4 py-2 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center gap-2 hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{t('nav.create')}</span>
          </button>
        </div>
      </section>

      {/* Quick Join by Invitation Code */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-white">{t('home.inviteTitle')}</h2>
            <p className="text-xs text-zinc-400">{t('home.inviteDesc')}</p>
          </div>
          <form onSubmit={handleQuickInviteJoin} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label={t('home.inviteTitle')}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder={t('home.invitePlaceholder')}
                maxLength={16}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
              />
            </div>
            <button
              type="submit"
              disabled={joiningByCode}
              className="min-h-11 px-4 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <span>{joiningByCode ? t('home.inviteJoining') : t('home.inviteJoinBtn')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Available Public Rooms Snapshot */}
        <div className="lg:col-span-7 bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-lg font-semibold text-white">{t('home.availableRooms')}</h2>
            <button
              type="button"
              onClick={() => setActiveSection('browse')}
              className="text-xs font-medium text-orange-400 hover:text-orange-300 cursor-pointer whitespace-nowrap"
            >
              {t('home.viewAllRooms')}
            </button>
          </div>

          {rooms.length === 0 ? (
            <div className="py-8 text-center space-y-3 border border-dashed border-white/10 rounded-xl px-4">
              <p className="text-sm text-zinc-400">{t('home.noRooms')}</p>
              <button
                type="button"
                onClick={() => setActiveSection('create')}
                className="min-h-10 px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold cursor-pointer"
              >
                {t('home.createFirstRoom')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {rooms.slice(0, 4).map((room) => (
                <div
                  key={room.id}
                  className="bg-[#1A1D26] border border-white/8 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-sm text-white truncate">{room.name}</h3>
                      {room.hasPasscode && (
                        <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="Passcode protected" />
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 line-clamp-2">
                      {room.description || t('home.hostedBy', { name: room.hostName })}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-zinc-400 tabular-nums inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      {room.participantCount} / {room.maxParticipants}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (room.hasPasscode) {
                          setActiveSection('browse');
                        } else {
                          joinRoom({ roomId: room.id });
                        }
                      }}
                      className="min-h-9 px-3.5 py-1.5 rounded-lg bg-[#0B0C10] hover:bg-white/10 border border-white/10 text-xs font-medium text-white transition-colors cursor-pointer"
                    >
                      {t('common.join')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
