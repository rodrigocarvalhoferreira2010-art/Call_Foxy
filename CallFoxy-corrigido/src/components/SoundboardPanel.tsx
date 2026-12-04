import React, { useMemo, useState } from 'react';
import { Globe, Lock, Pause, Play, Trash2, Upload, Volume2, VolumeX } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';
import { ALLOWED_SOUND_CATEGORIES, type SoundCategory } from '../utils/validation';

interface SoundboardPanelProps {
  allowRoomPlayback: boolean;
}

export function SoundboardPanel({ allowRoomPlayback }: SoundboardPanelProps) {
  const {
    user,
    sounds,
    playingSoundId,
    uploadSound,
    playSoundClip,
    stopSoundClip,
    toggleShareSound,
    deleteSound,
    setSoundboardPrefs,
  } = useCallFoxy();

  const [categoryFilter, setCategoryFilter] = useState<'all' | SoundCategory>('all');
  const [shareToRoom, setShareToRoom] = useState(true);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<SoundCategory>('reactions');
  const [uploadShared, setUploadShared] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const filteredSounds = useMemo(() => {
    return sounds.filter((s) => (categoryFilter === 'all' ? true : s.category === categoryFilter));
  }, [categoryFilter, sounds]);

  if (!user) return null;

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !title.trim()) return;
    setUploading(true);
    try {
      const clip = await uploadSound(selectedFile, {
        title: title.trim(),
        category,
        isShared: uploadShared,
      });
      if (clip) {
        setTitle('');
        setSelectedFile(null);
        setUploadOpen(false);
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Local Soundboard Controls */}
      <div className="p-3.5 border-b border-white/8 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSoundboardPrefs({ soundboardMuted: !user.soundboardMuted })}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
              user.soundboardMuted
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                : 'bg-[#0B0C10] border-white/10 text-zinc-200'
            }`}
          >
            {user.soundboardMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span>{user.soundboardMuted ? 'Muted Locally' : 'Audio On'}</span>
          </button>

          <button
            type="button"
            onClick={() => setUploadOpen((v) => !v)}
            className="px-3 py-1.5 rounded-lg callfoxy-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Audio</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] text-zinc-400 shrink-0">Volume</span>
          <input
            type="range"
            aria-label="Soundboard local volume"
            min={0}
            max={1}
            step={0.05}
            value={user.soundboardVolume}
            onChange={(e) => setSoundboardPrefs({ soundboardVolume: Number(e.target.value) })}
            className="w-full accent-[#FF6B2C]"
          />
          <span className="text-[11px] font-mono tabular-nums text-zinc-300 w-9 text-right">
            {Math.round(user.soundboardVolume * 100)}%
          </span>
        </div>

        {allowRoomPlayback ? (
          <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
            <span>Broadcast playback to room</span>
            <input
              type="checkbox"
              checked={shareToRoom}
              onChange={(e) => setShareToRoom(e.target.checked)}
              className="accent-[#FF6B2C]"
            />
          </label>
        ) : (
          <p className="text-[11px] text-amber-400">
            Room-wide soundboard broadcast is disabled by host (local preview only).
          </p>
        )}
      </div>

      {/* Upload Form Drawer */}
      {uploadOpen && (
        <form onSubmit={handleUploadSubmit} className="p-3.5 border-b border-white/8 bg-[#0B0C10] space-y-3">
          <div className="space-y-1">
            <label htmlFor="sb-title" className="block text-[11px] font-medium text-zinc-300">
              Clip Title
            </label>
            <input
              id="sb-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Studio Chime"
              maxLength={48}
              required
              className="w-full px-3 py-1.5 rounded-lg bg-[#13151C] border border-white/10 text-xs text-white focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="sb-cat" className="block text-[11px] font-medium text-zinc-300 mb-1">
                Category
              </label>
              <select
                id="sb-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as SoundCategory)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#13151C] border border-white/10 text-xs text-white"
              >
                {ALLOWED_SOUND_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.charAt(0).toUpperCase() + cat.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadShared}
                  onChange={(e) => setUploadShared(e.target.checked)}
                  className="accent-[#FF6B2C]"
                />
                <span>Shareable</span>
              </label>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="sb-file" className="block text-[11px] font-medium text-zinc-300">
              Audio File (MP3, WAV, OGG, WebM, max 10 MB)
            </label>
            <input
              id="sb-file"
              type="file"
              accept="audio/mpeg,audio/wav,audio/ogg,audio/webm,audio/mp4,.mp3,.wav,.ogg,.webm,.m4a"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              required
              className="w-full text-xs text-zinc-400 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-[#1A1D26] file:text-white file:text-xs cursor-pointer"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="px-3 py-1.5 rounded-lg bg-[#1A1D26] text-xs text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="px-3 py-1.5 rounded-lg callfoxy-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {uploading ? 'Uploading...' : 'Save Clip'}
            </button>
          </div>
        </form>
      )}

      {/* Category Filter */}
      <div className="px-3.5 py-2.5 border-b border-white/8 flex items-center gap-1.5 overflow-x-auto">
        {(['all', ...ALLOWED_SOUND_CATEGORIES] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              categoryFilter === cat ? 'bg-[#1A1D26] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {cat.charAt(0).toUpperCase() + cat.slice(1)}
          </button>
        ))}
      </div>

      {/* Sound List */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {filteredSounds.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-xs text-zinc-400">No audio clips uploaded in this category yet.</p>
          </div>
        ) : (
          filteredSounds.map((sound) => {
            const isPlaying = playingSoundId === sound.id;
            const isOwner = sound.ownerId === user.uid;
            return (
              <div
                key={sound.id}
                className="p-3 rounded-xl bg-[#1A1D26] border border-white/8 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    aria-label={isPlaying ? `Stop ${sound.title}` : `Play ${sound.title}`}
                    title={isPlaying ? 'Stop (for everyone, if you played it in the room or you are the host)' : 'Play'}
                    onClick={() => {
                      if (isPlaying) {
                        stopSoundClip();
                      } else {
                        playSoundClip(sound, allowRoomPlayback && shareToRoom);
                      }
                    }}
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                      isPlaying ? 'bg-emerald-500 text-white' : 'callfoxy-gradient text-white'
                    }`}
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{sound.title}</p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {sound.category} · {sound.ownerName}
                    </p>
                  </div>
                </div>

                {isOwner && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={sound.isShared ? `Make ${sound.title} private` : `Share ${sound.title}`}
                      onClick={() => toggleShareSound(sound.id, !sound.isShared)}
                      title={sound.isShared ? 'Shared with room' : 'Personal only'}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 cursor-pointer"
                    >
                      {sound.isShared ? (
                        <Globe className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-zinc-500" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${sound.title}`}
                      onClick={() => deleteSound(sound.id)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
