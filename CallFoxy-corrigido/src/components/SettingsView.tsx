import { useEffect, useState } from 'react';
import { LogOut, Mic, RefreshCw, Video, Volume2, VolumeX } from 'lucide-react';
import { useCallFoxy } from '../hooks/useCallFoxySession';

export function SettingsView() {
  const { user, updateProfile, logout, pushToast } = useCallFoxy();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState(user?.preferredAudioInput || '');
  const [selectedCam, setSelectedCam] = useState(user?.preferredVideoInput || '');
  const [soundboardMuted, setSoundboardMuted] = useState(user?.soundboardMuted || false);
  const [soundboardVolume, setSoundboardVolume] = useState(user?.soundboardVolume ?? 0.8);
  const [loadingDevices, setLoadingDevices] = useState(false);

  const loadDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    setLoadingDevices(true);
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list);
    } finally {
      setLoadingDevices(false);
    }
  };

  useEffect(() => {
    loadDevices();
  }, []);

  const requestPermissions = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      pushToast('error', 'Media devices API unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      stream.getTracks().forEach((t) => t.stop());
      await loadDevices();
      pushToast('success', 'Device labels unlocked.');
    } catch {
      pushToast('warning', 'Permission denied or no camera/mic detected.');
    }
  };

  if (!user) return null;

  const audioInputs = devices.filter((d) => d.kind === 'audioinput');
  const videoInputs = devices.filter((d) => d.kind === 'videoinput');

  const handleSaveAudioPrefs = async () => {
    await updateProfile({
      soundboardMuted,
      soundboardVolume,
      preferredAudioInput: selectedMic,
      preferredVideoInput: selectedCam,
    });
  };

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="bg-[#13151C] border border-white/8 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/8">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Settings
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Manage default audio/video devices, soundboard playback, and account access.
            </p>
          </div>
          <button
            type="button"
            onClick={requestPermissions}
            className="px-3.5 py-2 rounded-xl bg-[#1A1D26] hover:bg-[#232734] border border-white/10 text-xs font-medium text-zinc-200 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingDevices ? 'animate-spin' : ''}`} />
            <span>Detect Devices</span>
          </button>
        </div>

        {/* Audio & Video Device Defaults */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-white">Default Media Devices</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="settings-mic" className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                <Mic className="w-3.5 h-3.5 text-orange-400" />
                <span>Microphone Input</span>
              </label>
              <select
                id="settings-mic"
                value={selectedMic}
                onChange={(e) => setSelectedMic(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white focus:outline-none focus:border-orange-500"
              >
                <option value="">System Default Microphone</option>
                {audioInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Microphone ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-cam" className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                <Video className="w-3.5 h-3.5 text-pink-400" />
                <span>Camera Input</span>
              </label>
              <select
                id="settings-cam"
                value={selectedCam}
                onChange={(e) => setSelectedCam(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C10] border border-white/10 text-sm text-white focus:outline-none focus:border-orange-500"
              >
                <option value="">System Default Camera</option>
                {videoInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Soundboard Playback Settings */}
        <div className="space-y-4 pt-5 border-t border-white/8">
          <h2 className="text-sm font-semibold text-white">Soundboard Playback</h2>

          <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[#0B0C10] border border-white/8 cursor-pointer">
            <div className="flex items-center gap-3">
              {soundboardMuted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
              <div>
                <p className="text-sm font-medium text-white">Mute Room Soundboard Locally</p>
                <p className="text-xs text-zinc-400">
                  Silence soundboard clips triggered by other participants on your device.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={soundboardMuted}
              onChange={(e) => setSoundboardMuted(e.target.checked)}
              className="w-4 h-4 accent-[#FF6B2C]"
            />
          </label>

          <div className="space-y-2 p-4 rounded-xl bg-[#0B0C10] border border-white/8">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="settings-sb-vol" className="font-medium text-zinc-300">
                Soundboard Volume
              </label>
              <span className="font-mono tabular-nums text-zinc-300">
                {Math.round(soundboardVolume * 100)}%
              </span>
            </div>
            <input
              id="settings-sb-vol"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={soundboardVolume}
              onChange={(e) => setSoundboardVolume(Number(e.target.value))}
              className="w-full accent-[#FF6B2C]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveAudioPrefs}
              className="px-5 py-2.5 rounded-xl callfoxy-gradient text-white text-sm font-semibold hover:opacity-95 cursor-pointer"
            >
              Save Preferences
            </button>
          </div>
        </div>

        {/* Account Sign Out */}
        <div className="pt-5 border-t border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-white">Session</p>
            <p className="text-xs text-zinc-400">
              Signed in as {user.username} ({user.isGuest ? 'Guest identity' : 'Registered account'}).
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="px-4 py-2 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-300 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </main>
  );
}
