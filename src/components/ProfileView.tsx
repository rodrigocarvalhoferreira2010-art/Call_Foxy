import React, { useEffect, useState } from 'react';
import { Camera, Check, ShieldAlert, UserCheck } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { useLanguage } from '../hooks/useLanguage';
import { resolveMediaUrl } from '../config/api';
import { resolveAuthErrorTranslationKey } from '../utils/authErrors';
import type { UserStatus } from '../utils/validation';

const PRESET_AVATARS = [
  {
    label: 'Ember Fox',
    url: '/src/assets/images/avatar_fox_orange_1796410113166.jpg',
  },
  {
    label: 'Nocturne Fox',
    url: '/src/assets/images/avatar_fox_violet_1796410114630.jpg',
  },
];

export function ProfileView() {
  const { user, updateProfile, uploadAvatar, loginWithGoogle, pushToast } = useCallFoxy();
  const { t } = useLanguage();
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [status, setStatus] = useState<UserStatus>(user?.status || 'online');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (user) {
      setUsername(user.username);
      setBio(user.bio);
      setStatus(user.status);
    }
  }, [user]);

  if (!user) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({
        username: username.trim(),
        bio: bio.trim(),
        status,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await uploadAvatar(file);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {user.isGuest && (
        <section className="bg-[#13151C] border border-orange-500/30 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-orange-300">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{t('profile.guestTitle')}</span>
            </div>
            <p className="text-xs text-zinc-400">{t('profile.guestDesc')}</p>
          </div>
          <button
            type="button"
            onClick={() =>
              loginWithGoogle().catch((err) => {
                const key = resolveAuthErrorTranslationKey(err);
                pushToast(key ? 'warning' : 'error', key ? t(key) : err?.message || 'Upgrade failed');
              })
            }
            className="min-h-10 px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('profile.upgradeGoogle')}
          </button>
        </section>
      )}

      <section className="bg-[#13151C] border border-white/8 rounded-2xl p-5 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/8">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <img
                src={resolveMediaUrl(user.avatarUrl) || PRESET_AVATARS[0].url}
                alt={`${user.username} avatar`}
                referrerPolicy="no-referrer"
                className="w-20 h-20 rounded-2xl object-cover border border-white/15"
              />
              <label
                htmlFor="avatar-upload-input"
                className="absolute -bottom-2 -right-2 p-2 rounded-xl bg-[#1A1D26] border border-white/15 text-zinc-200 hover:text-white cursor-pointer shadow-lg"
                title="Upload profile picture"
              >
                <Camera className="w-4 h-4" />
                <input
                  id="avatar-upload-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarFile}
                  disabled={uploading}
                  className="sr-only"
                />
              </label>
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                {user.username}
              </h1>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                {user.isGuest
                  ? t('profile.guestId', { id: user.uid })
                  : user.email || t('profile.registeredLabel')}
              </p>
              {uploading && <p className="text-xs text-orange-400 mt-1">{t('profile.uploadingPic')}</p>}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {PRESET_AVATARS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => updateProfile({ avatarUrl: preset.url })}
                className="p-1 rounded-xl border border-white/10 hover:border-orange-500 transition-colors cursor-pointer"
                title={preset.label}
              >
                <img
                  src={preset.url}
                  alt={preset.label}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-lg object-cover"
                />
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="profile-username" className="block text-xs font-medium text-zinc-300">
                {t('profile.usernameLabel')}
              </label>
              <input
                id="profile-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                minLength={2}
                maxLength={32}
                required
                className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white focus:outline-none focus:border-orange-500"
              />
              <p className="text-[11px] text-zinc-500">{t('profile.usernameHint')}</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="profile-status" className="block text-xs font-medium text-zinc-300">
                {t('profile.statusLabel')}
              </label>
              <select
                id="profile-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
                className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white focus:outline-none focus:border-orange-500"
              >
                <option value="online">{t('common.online')}</option>
                <option value="away">{t('common.away')}</option>
                <option value="busy">{t('common.busy')}</option>
                <option value="in-call">{t('common.inCall')}</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-bio" className="block text-xs font-medium text-zinc-300">
              {t('profile.bioLabel')}
            </label>
            <textarea
              id="profile-bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder={t('profile.bioPlaceholder')}
              maxLength={240}
              rows={3}
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500 resize-none"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <span className="text-xs text-zinc-500 inline-flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              {user.isGuest ? t('profile.guestSync') : t('profile.accountSync')}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 px-5 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? t('profile.saving') : t('profile.saveBtn')}</span>
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
