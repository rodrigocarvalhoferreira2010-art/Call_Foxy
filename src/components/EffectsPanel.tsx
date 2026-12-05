import { Mic, Sliders, Sparkles, Video } from 'lucide-react';
import { useLanguage } from '../hooks/useLanguage';
import type { VideoFilterType, VoiceEffectType } from '../types/callfoxy';
import type { MediaDeviceOption } from '../hooks/useWebRTC';

interface EffectsPanelProps {
  voiceEffect: VoiceEffectType;
  pitchSemitones: number;
  videoFilter: VideoFilterType;
  devices: MediaDeviceOption[];
  selectedMicId: string;
  selectedCamId: string;
  onVoiceEffectChange: (effect: VoiceEffectType, semitones?: number) => void;
  onVideoFilterChange: (filter: VideoFilterType) => void;
  onMicDeviceChange: (deviceId: string) => void;
  onCamDeviceChange: (deviceId: string) => void;
}

export function EffectsPanel({
  voiceEffect,
  pitchSemitones,
  videoFilter,
  devices,
  selectedMicId,
  selectedCamId,
  onVoiceEffectChange,
  onVideoFilterChange,
  onMicDeviceChange,
  onCamDeviceChange,
}: EffectsPanelProps) {
  const { t } = useLanguage();
  const micDevices = devices.filter((d) => d.kind === 'audioinput');
  const camDevices = devices.filter((d) => d.kind === 'videoinput');

  const voiceOptions: { id: VoiceEffectType; label: string; desc: string }[] = [
    { id: 'original', label: t('fx.original'), desc: t('fx.originalDesc') },
    { id: 'radio', label: t('fx.radio'), desc: t('fx.radioDesc') },
    { id: 'echo', label: t('fx.echo'), desc: t('fx.echoDesc') },
    { id: 'pitch', label: t('fx.pitch'), desc: t('fx.pitchDesc') },
  ];

  const videoOptions: { id: VideoFilterType; label: string }[] = [
    { id: 'none', label: t('fx.normal') },
    { id: 'grayscale', label: t('fx.grayscale') },
    { id: 'warm', label: t('fx.warm') },
    { id: 'cool', label: t('fx.cool') },
    { id: 'blur', label: t('fx.blur') },
  ];

  return (
    <div className="p-4 space-y-6 overflow-y-auto h-full">
      {/* Voice Effects */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Sliders className="w-3.5 h-3.5 text-orange-400" />
          <span>{t('fx.voiceTitle')}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {voiceOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={voiceEffect === opt.id}
              aria-label={`${opt.label} — ${opt.desc}`}
              onClick={() => onVoiceEffectChange(opt.id)}
              className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                voiceEffect === opt.id
                  ? 'bg-[#1A1D26] border-orange-500/70'
                  : 'bg-[#0B0C10] border-white/8 hover:border-white/15'
              }`}
            >
              <p className="text-xs font-semibold text-white">{opt.label}</p>
              <p className="text-[11px] text-zinc-400 mt-0.5">{opt.desc}</p>
            </button>
          ))}
        </div>

        {voiceEffect === 'pitch' && (
          <div className="p-3 rounded-xl bg-[#0B0C10] border border-white/8 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pitch-slider" className="text-zinc-300 font-medium">
                {t('fx.pitchOffset')}
              </label>
              <span className="font-mono tabular-nums text-orange-300">
                {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} st
              </span>
            </div>
            <input
              id="pitch-slider"
              type="range"
              min={-8}
              max={8}
              step={1}
              value={pitchSemitones}
              onChange={(e) => onVoiceEffectChange('pitch', Number(e.target.value))}
              className="w-full accent-[#FF6B2C]"
            />
          </div>
        )}
      </section>

      {/* Video Filters */}
      <section className="space-y-3 pt-4 border-t border-white/8">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Sparkles className="w-3.5 h-3.5 text-pink-400" />
          <span>{t('fx.videoTitle')}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {videoOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={videoFilter === opt.id}
              onClick={() => onVideoFilterChange(opt.id)}
              className={`px-3 py-2.5 rounded-xl border text-xs font-medium text-left transition-colors cursor-pointer ${
                videoFilter === opt.id
                  ? 'bg-[#1A1D26] border-pink-500/70 text-white'
                  : 'bg-[#0B0C10] border-white/8 text-zinc-300 hover:border-white/15'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">{t('fx.blurHint')}</p>
      </section>

      {/* Device Selectors */}
      <section className="space-y-3 pt-4 border-t border-white/8">
        <div className="space-y-1.5">
          <label htmlFor="room-mic-select" className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
            <Mic className="w-3.5 h-3.5 text-orange-400" />
            <span>{t('fx.micDevice')}</span>
          </label>
          <select
            id="room-mic-select"
            value={selectedMicId}
            onChange={(e) => onMicDeviceChange(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-xs text-white"
          >
            <option value="">{t('fx.defaultMic')}</option>
            {micDevices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `${t('fx.micDevice')} ${i + 1}`}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="room-cam-select" className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
            <Video className="w-3.5 h-3.5 text-pink-400" />
            <span>{t('fx.camDevice')}</span>
          </label>
          <select
            id="room-cam-select"
            value={selectedCamId}
            onChange={(e) => onCamDeviceChange(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#0B0C10] border border-white/10 text-xs text-white"
          >
            <option value="">{t('fx.defaultCam')}</option>
            {camDevices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `${t('fx.camDevice')} ${i + 1}`}
              </option>
            ))}
          </select>
        </div>
      </section>
    </div>
  );
}
