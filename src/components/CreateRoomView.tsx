import React, { useState } from 'react';
import { Globe, Lock, Plus, ShieldCheck } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { syncRoomToFirestore } from '../firebase';
import type { RoomTheme } from '../utils/validation';

const THEMES: { id: RoomTheme; label: string; preview: string }[] = [
  { id: 'ember', label: 'Ember Sunset', preview: 'from-[#FF6B2C] via-[#EC4899] to-[#8B5CF6]' },
  { id: 'aurora', label: 'Aurora Violet', preview: 'from-[#EC4899] via-[#A855F7] to-[#6366F1]' },
  { id: 'midnight', label: 'Midnight Slate', preview: 'from-[#3B82F6] via-[#6366F1] to-[#1E293B]' },
  { id: 'crimson', label: 'Crimson Pulse', preview: 'from-[#F43F5E] via-[#FB7185] to-[#F97316]' },
];

export function CreateRoomView() {
  const { createRoom, joinRoom, firebaseUser } = useCallFoxy();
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) {
      setError('Room name must be at least 2 characters.');
      return;
    }
    if (passcode.trim().length > 0 && passcode.trim().length < 4) {
      setError('Optional access code must be at least 4 characters.');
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
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
      <div className="bg-[#13151C] border border-white/8 rounded-2xl p-6 sm:p-8 space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Create Room
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Configure visibility, capacity, room appearance, and host permissions.
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <label htmlFor="room-name" className="block text-xs font-medium text-zinc-300">
              Room Name
            </label>
            <input
              id="room-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Late Night Mix Session"
              maxLength={60}
              required
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="room-description" className="block text-xs font-medium text-zinc-300">
              Description
            </label>
            <textarea
              id="room-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this room for?"
              maxLength={300}
              rows={3}
              className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500 resize-none"
            />
          </div>

          {/* Public vs Private */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-300">Room Visibility</span>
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
                  <span>Public Room</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Discoverable in Browse Rooms. Anyone can join unless an optional access code is set.
                </p>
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
                  <span>Private Room</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Hidden from public listings. Requires a server-verified invitation code to enter.
                </p>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="room-passcode" className="block text-xs font-medium text-zinc-300">
                Optional Access Code
              </label>
              <input
                id="room-passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Leave blank for none"
                maxLength={64}
                className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="room-capacity" className="block text-xs font-medium text-zinc-300">
                Max Participants ({maxParticipants} mesh peers)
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
              <p className="text-[11px] text-zinc-500">
                Capped at 12 for reliable peer-to-peer WebRTC mesh audio and video.
              </p>
            </div>
          </div>

          {/* Room Appearance */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-300">Room Appearance</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    theme === t.id
                      ? 'bg-[#1A1D26] border-orange-500/70'
                      : 'bg-[#0B0C10] border-white/8 hover:border-white/15'
                  }`}
                >
                  <div className={`h-3 w-full rounded-md bg-gradient-to-r ${t.preview} mb-2`} />
                  <span className="text-xs font-medium text-white">{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Host Permissions */}
          <div className="space-y-3 pt-2 border-t border-white/8">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
              <ShieldCheck className="w-4 h-4 text-orange-400" />
              <span>Participant Permissions</span>
            </div>
            <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-[#0B0C10] border border-white/8 cursor-pointer">
              <span className="text-sm text-zinc-200">Allow participants to share their screen</span>
              <input
                type="checkbox"
                checked={allowScreenShare}
                onChange={(e) => setAllowScreenShare(e.target.checked)}
                className="w-4 h-4 accent-[#FF6B2C]"
              />
            </label>
            <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-[#0B0C10] border border-white/8 cursor-pointer">
              <span className="text-sm text-zinc-200">Allow room soundboard playback</span>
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
              className="px-6 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold flex items-center gap-2 hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? 'Creating Room...' : 'Create & Join Room'}</span>
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
