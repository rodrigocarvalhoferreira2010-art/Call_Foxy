import React, { useState } from 'react';
import { Camera, Check, ShieldAlert, UserCheck } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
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
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [status, setStatus] = useState<UserStatus>(user?.status || 'online');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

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
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {user.isGuest && (
        <section className="bg-[#13151C] border border-orange-500/30 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-orange-300">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Temporary Guest Profile</span>
            </div>
            <p className="text-xs text-zinc-400">
              Upgrade to a registered Google account to keep your username, bio, avatar, rooms, and uploaded sounds across sessions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loginWithGoogle().catch((err) => pushToast('error', err.message || 'Upgrade failed'))}
            className="px-4 py-2 rounded-xl callfoxy-gradient text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Upgrade with Google
          </button>
        </section>
      )}

      <section className="bg-[#13151C] border border-white/8 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/8">
          <div className="flex items-center gap-4">
            <div className="relative">
              <img
                src={user.avatarUrl || PRESET_AVATARS[0].url}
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
            <div>
              <h1 className="font-display text-2xl font-bold text-white">{user.username}</h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                {user.isGuest ? `Guest ID: ${user.uid}` : user.email || 'Registered Account'}
              </p>
              {uploading && <p className="text-xs text-orange-400 mt-1">Uploading picture...</p>}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {PRESET_AVATARS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => updateProfile({ avatarUrl: preset.url })}
                className="p-1 rounded-xl border border-white/10 hover:border-orange-500 transition-colors cursor-pointer"
                title={`Use ${preset.label} avatar`}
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
                Display Username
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
            </div>

            <div className="space-y-1.5">
              <label htmlFor="profile-status" className="block text-xs font-medium text-zinc-300">
                Presence Status
              </label>
              <select
                id="profile-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
                className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white focus:outline-none focus:border-orange-500"
              >
                <option value="online">Online</option>
                <option value="away">Away</option>
                <option value="busy">Busy</option>
                <option value="in-call">In a Call</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-bio" className="block text-xs font-medium text-zinc-300">
              Short Description
            </label>
            <textarea
              id="profile-bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell others what you are working on or listening to..."
              maxLength={240}
              rows={3}
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500 resize-none"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-zinc-500 inline-flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5" />
              {user.isGuest ? 'Saved to current guest identity' : 'Synced to your CallFoxy profile'}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold inline-flex items-center gap-2 hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
