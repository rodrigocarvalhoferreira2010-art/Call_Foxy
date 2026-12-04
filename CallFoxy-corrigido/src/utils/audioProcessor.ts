import type { VoiceEffectType } from '../types/callfoxy';

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 44100;
  const buffer = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buffer);
  const deg = Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export class VoiceEffectsProcessor {
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private analyser: AnalyserNode | null = null;
  private cleanupChain: (() => void) | null = null;
  private currentEffect: VoiceEffectType = 'original';
  private pitchSemitones = 4;

  public async attach(rawStream: MediaStream): Promise<MediaStream> {
    this.dispose();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return rawStream;
    }

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }

    const source = ctx.createMediaStreamSource(rawStream);
    const destination = ctx.createMediaStreamDestination();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    this.ctx = ctx;
    this.source = source;
    this.destination = destination;
    this.analyser = analyser;

    this.rebuildChain();
    return destination.stream;
  }

  public setEffect(effect: VoiceEffectType, pitchSemitones?: number): void {
    this.currentEffect = effect;
    if (typeof pitchSemitones === 'number') {
      this.pitchSemitones = Math.max(-8, Math.min(8, pitchSemitones));
    }
    if (this.ctx && this.source && this.destination) {
      this.rebuildChain();
    }
  }

  public getOutputStream(): MediaStream | null {
    return this.destination?.stream || null;
  }

  public getAudioLevel(): number {
    if (!this.analyser) return 0;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      sum += data[i];
    }
    return sum / (data.length * 255);
  }

  private rebuildChain(): void {
    if (!this.ctx || !this.source || !this.destination || !this.analyser) return;
    if (this.cleanupChain) {
      this.cleanupChain();
      this.cleanupChain = null;
    }

    try {
      this.source.disconnect();
    } catch {
      // ignore
    }

    const ctx = this.ctx;
    const nodes: AudioNode[] = [];

    if (this.currentEffect === 'original') {
      this.source.connect(this.analyser);
      this.analyser.connect(this.destination);
      this.cleanupChain = () => {
        try {
          this.source?.disconnect();
          this.analyser?.disconnect();
        } catch {
          // ignore
        }
      };
      return;
    }

    if (this.currentEffect === 'radio') {
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 520;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 2600;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(28);
      shaper.oversample = '2x';

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.ratio.value = 8;

      this.source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(shaper);
      shaper.connect(comp);
      comp.connect(this.analyser);
      this.analyser.connect(this.destination);
      nodes.push(highpass, lowpass, shaper, comp);
    } else if (this.currentEffect === 'echo') {
      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.85;

      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.24;

      const feedback = ctx.createGain();
      feedback.gain.value = 0.42;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.55;

      const merger = ctx.createGain();

      this.source.connect(dryGain);
      dryGain.connect(merger);

      this.source.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(wetGain);
      wetGain.connect(merger);

      merger.connect(this.analyser);
      this.analyser.connect(this.destination);
      nodes.push(dryGain, delay, feedback, wetGain, merger);
    } else if (this.currentEffect === 'pitch') {
      // Real-time pitch shift using modulated delay-line doppler shifter + formant filter
      const ratio = Math.pow(2, this.pitchSemitones / 12);
      const delayA = ctx.createDelay(0.2);
      const delayB = ctx.createDelay(0.2);
      const gainA = ctx.createGain();
      const gainB = ctx.createGain();
      const mix = ctx.createGain();

      // Formant warmth filter
      const filter = ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = ratio > 1 ? 1800 : 420;
      filter.gain.value = 4.5;

      // Sawtooth LFO phase modulation to shift pitch continuously
      const bufferSize = 2048;
      const windowMs = 0.05;
      const freq = (1 - ratio) / windowMs;
      let phase = 0;

      // Use ScriptProcessor as reliable cross-browser granular ring-buffer pitch shifter
      const ringSize = 8192;
      const ring = new Float32Array(ringSize);
      let writeIdx = 0;
      let readA = 0;
      let readB = ringSize / 2;

      const processor = ctx.createScriptProcessor(bufferSize, 1, 1);
      processor.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        const output = e.outputBuffer.getChannelData(0);
        const fadeLen = 1024;
        for (let i = 0; i < input.length; i++) {
          ring[writeIdx] = input[i];
          writeIdx = (writeIdx + 1) % ringSize;

          const idxA0 = Math.floor(readA) % ringSize;
          const idxA1 = (idxA0 + 1) % ringSize;
          const fracA = readA - Math.floor(readA);
          const sampleA = ring[idxA0] * (1 - fracA) + ring[idxA1] * fracA;

          const idxB0 = Math.floor(readB) % ringSize;
          const idxB1 = (idxB0 + 1) % ringSize;
          const fracB = readB - Math.floor(readB);
          const sampleB = ring[idxB0] * (1 - fracB) + ring[idxB1] * fracB;

          const dist = Math.abs(((readA - writeIdx + ringSize) % ringSize) - ringSize / 2);
          const wA = Math.max(0, Math.min(1, 1 - dist / fadeLen));
          const wB = 1 - wA;

          output[i] = sampleA * wA + sampleB * wB;

          readA = (readA + ratio) % ringSize;
          readB = (readB + ratio) % ringSize;
          phase += freq / ctx.sampleRate;
          if (phase > 1) phase -= 1;
        }
      };

      this.source.connect(processor);
      processor.connect(filter);
      filter.connect(this.analyser);
      this.analyser.connect(this.destination);
      nodes.push(delayA, delayB, gainA, gainB, mix, filter, processor);
    }

    this.cleanupChain = () => {
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        this.source?.disconnect();
        this.analyser?.disconnect();
      } catch {
        // ignore
      }
    };
  }

  public dispose(): void {
    if (this.cleanupChain) {
      this.cleanupChain();
      this.cleanupChain = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.source = null;
    this.destination = null;
    this.analyser = null;
  }
}
