import React, { useEffect, useMemo, useState } from 'react';
import { KeyRound, Lock, Plus, RefreshCw, Search, Users, Wifi, WifiOff, X } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';
import type { RoomSummary } from '../types/callfoxy';

export function BrowseRoomsView() {
  const { rooms, loadingRooms, refreshRooms, joinRoom, wsStatus, setActiveSection } = useCallFoxy();
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'public' | 'protected'>('all');

  const [passcodeRoom, setPasscodeRoom] = useState<RoomSummary | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteInput, setInviteInput] = useState('');
  const [submittingJoin, setSubmittingJoin] = useState(false);

  useEffect(() => {
    refreshRooms();
  }, [refreshRooms]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rooms.filter((r) => {
      if (filter === 'public' && !r.isPublic) return false;
      if (filter === 'protected' && !r.hasPasscode) return false;
      if (q && !r.name.toLowerCase().includes(q) && !r.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [filter, query, rooms]);

  const handleJoinClick = async (room: RoomSummary) => {
    if (room.hasPasscode) {
      setPasscodeRoom(room);
      setPasscodeInput('');
      return;
    }
    setSubmittingJoin(true);
    try {
      await joinRoom({ roomId: room.id });
    } finally {
      setSubmittingJoin(false);
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeRoom) return;
    setSubmittingJoin(true);
    try {
      const ok = await joinRoom({ roomId: passcodeRoom.id, passcode: passcodeInput });
      if (ok) {
        setPasscodeRoom(null);
        setPasscodeInput('');
      }
    } finally {
      setSubmittingJoin(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteInput.trim()) return;
    setSubmittingJoin(true);
    try {
      const ok = await joinRoom({ inviteCode: inviteInput.trim().toUpperCase() });
      if (ok) {
        setInviteModalOpen(false);
        setInviteInput('');
      }
    } finally {
      setSubmittingJoin(false);
    }
  };

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {t('browse.title')}
          </h1>
          <p className="text-sm text-zinc-400 mt-1">{t('browse.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setInviteModalOpen(true)}
            className="min-h-10 px-4 py-2 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 text-orange-400" />
            <span>{t('browse.enterInviteCode')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('create')}
            className="min-h-10 px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold flex items-center gap-2 hover:opacity-95 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('browse.newRoom')}</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-[#13151C] border border-white/8 rounded-2xl p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label={t('browse.searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('browse.searchPlaceholder')}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
          />
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2.5">
          <div
            role="group"
            aria-label="Room visibility filter"
            className="flex items-center gap-1 p-1 bg-[#0B0C10] rounded-xl border border-white/8 overflow-x-auto"
          >
            {([
              { id: 'all', label: t('browse.filterAll') },
              { id: 'public', label: t('browse.filterPublic') },
              { id: 'protected', label: t('browse.filterProtected') },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-8 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab.id ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => refreshRooms()}
            disabled={loadingRooms}
            aria-label={t('browse.refreshAria')}
            className="min-h-10 min-w-10 p-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-zinc-300 hover:text-white cursor-pointer disabled:opacity-50 flex items-center justify-center shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loadingRooms ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Room Cards Grid */}
      {loadingRooms && rooms.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 rounded-2xl bg-[#13151C] border border-white/8 animate-pulse" />
          ))}
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="bg-[#13151C] border border-white/8 rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <p className="text-base font-medium text-white">{t('browse.emptyTitle')}</p>
          <p className="text-sm text-zinc-400">{t('browse.emptyDesc')}</p>
          <button
            type="button"
            onClick={() => setActiveSection('create')}
            className="inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-xl callfoxy-gradient text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('nav.create')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filteredRooms.map((room) => {
            const isFull = room.participantCount >= room.maxParticipants;
            const serverAvailable = wsStatus === 'connected';
            const themeAccent =
              room.theme === 'aurora'
                ? 'from-fuchsia-500/30 to-violet-600/20'
                : room.theme === 'midnight'
                  ? 'from-indigo-500/30 to-slate-800/20'
                  : room.theme === 'crimson'
                    ? 'from-rose-500/30 to-orange-600/20'
                    : 'from-orange-500/30 to-pink-600/20';

            return (
              <article
                key={room.id}
                className="bg-[#13151C] border border-white/8 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors hover:border-white/15"
              >
                <div>
                  <div className={`h-2 w-full bg-gradient-to-r ${themeAccent}`} />
                  <div className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-display text-lg font-semibold text-white truncate">
                          {room.name}
                        </h2>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {t('browse.hostLabel', { name: room.hostName })} ·{' '}
                          {room.isPublic ? t('common.public') : t('common.private')}
                        </p>
                      </div>
                      {room.hasPasscode && (
                        <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-1" aria-label="Password protected" />
                      )}
                    </div>

                    <p className="text-sm text-zinc-300 line-clamp-2 min-h-[2.5rem]">
                      {room.description || t('browse.defaultDesc')}
                    </p>
                  </div>
                </div>

                <div className="px-5 py-4 border-t border-white/6 flex items-center justify-between gap-3 bg-[#0F1117]">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-zinc-300 tabular-nums">
                      <Users className="w-3.5 h-3.5 text-zinc-400" />
                      {room.participantCount} / {room.maxParticipants}
                    </span>
                    <span aria-hidden="true" className="text-zinc-600">·</span>
                    {!serverAvailable ? (
                      <span className="inline-flex items-center gap-1 text-amber-400">
                        <WifiOff className="w-3.5 h-3.5" />
                        <span>{t('common.offline')}</span>
                      </span>
                    ) : isFull ? (
                      <span className="inline-flex items-center gap-1 text-rose-400">
                        <WifiOff className="w-3.5 h-3.5" />
                        <span>{t('browse.full')}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <Wifi className="w-3.5 h-3.5" />
                        <span>{t('browse.available')}</span>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isFull || submittingJoin}
                    onClick={() => handleJoinClick(room)}
                    className="min-h-9 px-4 py-1.5 rounded-xl callfoxy-gradient text-white text-xs font-semibold hover:opacity-95 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    {isFull ? t('browse.roomFull') : t('browse.joinRoom')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Passcode Prompt Modal */}
      {passcodeRoom && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="passcode-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <form
            onSubmit={handlePasscodeSubmit}
            className="w-full max-w-md bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="passcode-modal-title" className="font-display text-lg font-semibold text-white">
                {t('browse.passcodeTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setPasscodeRoom(null)}
                aria-label={t('common.close')}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-zinc-400">
              {t('browse.passcodeDesc', { name: passcodeRoom.name })}
            </p>
            <input
              type="password"
              aria-label={t('browse.passcodePlaceholder')}
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder={t('browse.passcodePlaceholder')}
              required
              autoFocus
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPasscodeRoom(null)}
                className="px-4 py-2 rounded-xl bg-[#1A1D26] text-xs font-medium text-zinc-300 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submittingJoin}
                className="px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold cursor-pointer"
              >
                {submittingJoin ? t('browse.verifying') : t('browse.unlockJoin')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Invite Code Modal */}
      {inviteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <form
            onSubmit={handleInviteSubmit}
            className="w-full max-w-md bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="invite-modal-title" className="font-display text-lg font-semibold text-white">
                {t('browse.inviteModalTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                aria-label={t('common.close')}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-zinc-400">{t('browse.inviteModalDesc')}</p>
            <input
              type="text"
              aria-label={t('browse.inviteModalTitle')}
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
              placeholder={t('home.invitePlaceholder')}
              maxLength={16}
              required
              autoFocus
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#1A1D26] text-xs font-medium text-zinc-300 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submittingJoin}
                className="px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold cursor-pointer"
              >
                {submittingJoin ? t('home.inviteJoining') : t('browse.joinRoom')}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
