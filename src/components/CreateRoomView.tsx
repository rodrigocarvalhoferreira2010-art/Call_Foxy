import React, { useState } from 'react';
import { Globe, Lock, Plus, ShieldCheck } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';
import { syncRoomToFirestore } from '../firebase';
import type { RoomTheme } from '../utils/validation';

export function CreateRoomView() {
  const { createRoom, joinRoom, firebaseUser } = useCallFoxy();
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [maxParticipants, setMaxParticipants] = useState(6);
  const [theme, setTheme] = useState<RoomTheme>('ember');
  const [allowScreenShare, setAllowScreenShare] = useState(true);
  const [allowSoundboard, setAllowSoundboard] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const themes: { id: RoomTheme; label: string; preview: string }[] = [
    { id: 'ember', label: t('create.themeEmber'), preview: 'from-[#FF6B2C] via-[#EC4899] to-[#8B5CF6]' },
    { id: 'aurora', label: t('create.themeAurora'), preview: 'from-[#EC4899] via-[#A855F7] to-[#6366F1]' },
    { id: 'midnight', label: t('create.themeMidnight'), preview: 'from-[#3B82F6] via-[#6366F1] to-[#1E293B]' },
    { id: 'crimson', label: t('create.themeCrimson'), preview: 'from-[#F43F5E] via-[#FB7185] to-[#F97316]' },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) {
      setError(t('create.nameError'));
      return;
    }
    if (passcode.trim().length > 0 && passcode.trim().length < 4) {
      setError(t('create.passcodeError'));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createRoom({
        name: name.trim(),
        description: description.trim(),
        isPublic,
        passcode: passcode.trim(),
        maxParticipants,
        theme,
        allowScreenShare,
        allowSoundboard,
      });
      if (created) {
        if (firebaseUser) {
          syncRoomToFirestore(created).catch(() => undefined);
        }
        await joinRoom({ roomId: created.id, passcode: passcode.trim() || undefined });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {t('create.title')}
          </h1>
          <p className="text-sm text-zinc-400 mt-1">{t('create.subtitle')}</p>
        </div>

        {error && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <label htmlFor="room-name" className="block text-xs font-medium text-zinc-300">
              {t('create.nameLabel')}
            </label>
            <input
              id="room-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('create.namePlaceholder')}
              maxLength={60}
              required
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="room-description" className="block text-xs font-medium text-zinc-300">
              {t('create.descLabel')}
            </label>
            <textarea
              id="room-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('create.descPlaceholder')}
              maxLength={300}
              rows={3}
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500 resize-none"
            />
          </div>

          {/* Public vs Private */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-300">{t('create.visibility')}</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  isPublic
                    ? 'bg-[#1A1D26] border-orange-500/70'
                    : 'bg-[#0B0C10] border-white/8 hover:border-white/15'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-sm text-white">
                  <Globe className="w-4 h-4 text-emerald-400" />
                  <span>{t('create.publicRoom')}</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">{t('create.publicDesc')}</p>
              </button>

              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  !isPublic
                    ? 'bg-[#1A1D26] border-orange-500/70'
                    : 'bg-[#0B0C10] border-white/8 hover:border-white/15'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-sm text-white">
                  <Lock className="w-4 h-4 text-pink-400" />
                  <span>{t('create.privateRoom')}</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">{t('create.privateDesc')}</p>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="room-passcode" className="block text-xs font-medium text-zinc-300">
                {t('create.passcodeLabel')}
              </label>
              <input
                id="room-passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={t('create.passcodePlaceholder')}
                maxLength={64}
                className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="room-capacity" className="block text-xs font-medium text-zinc-300">
                {t('create.capacityLabel', { count: maxParticipants })}
              </label>
              <input
                id="room-capacity"
                type="range"
                min={2}
                max={12}
                value={maxParticipants}
                onChange={(e) => setMaxParticipants(Number(e.target.value))}
                className="w-full accent-[#FF6B2C] mt-2"
              />
              <p className="text-[11px] text-zinc-500">{t('create.capacityHint')}</p>
            </div>
          </div>

          {/* Room Appearance */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-300">{t('create.appearance')}</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {themes.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    theme === item.id
                      ? 'bg-[#1A1D26] border-orange-500/70'
                      : 'bg-[#0B0C10] border-white/8 hover:border-white/15'
                  }`}
                >
                  <div className={`h-3 w-full rounded-md bg-gradient-to-r ${item.preview} mb-2`} />
                  <span className="text-xs font-medium text-white">{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Host Permissions */}
          <div className="space-y-3 pt-2 border-t border-white/8">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
              <ShieldCheck className="w-4 h-4 text-orange-400" />
              <span>{t('create.permissions')}</span>
            </div>
            <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-[#0B0C10] border border-white/8 cursor-pointer">
              <span className="text-sm text-zinc-200">{t('create.allowScreen')}</span>
              <input
                type="checkbox"
                checked={allowScreenShare}
                onChange={(e) => setAllowScreenShare(e.target.checked)}
                className="w-4 h-4 accent-[#FF6B2C]"
              />
            </label>
            <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-[#0B0C10] border border-white/8 cursor-pointer">
              <span className="text-sm text-zinc-200">{t('create.allowSound')}</span>
              <input
                type="checkbox"
                checked={allowSoundboard}
                onChange={(e) => setAllowSoundboard(e.target.checked)}
                className="w-4 h-4 accent-[#FF6B2C]"
              />
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto min-h-11 px-6 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? t('create.creating') : t('create.submit')}</span>
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
