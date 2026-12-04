import type { VideoFilterType } from '../types/callfoxy';

/**
 * Temporizador que continua a correr com o separador em segundo plano.
 * O requestAnimationFrame pára quando o separador fica escondido, o que congelava
 * a câmara com filtro para os outros participantes. Um Worker não é travado assim.
 */
function createBackgroundTicker(fps: number, onTick: () => void): () => void {
  try {
    const src = `setInterval(function(){postMessage(0)}, ${Math.round(1000 / fps)});`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = () => onTick();
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = window.setInterval(onTick, Math.round(1000 / fps));
    return () => window.clearInterval(id);
  }
}

export class VideoEffectsProcessor {
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private outputStream: MediaStream | null = null;
  private stopTicker: (() => void) | null = null;
  private currentFilter: VideoFilterType = 'none';
  private active = false;

  public async attach(rawStream: MediaStream, initialFilter: VideoFilterType): Promise<MediaStream> {
    this.dispose();
    this.currentFilter = initialFilter;

    const videoTrack = rawStream.getVideoTracks()[0];
    if (!videoTrack) return rawStream;

    const settings = videoTrack.getSettings();
    const width = settings.width || 640;
    const height = settings.height || 480;

    const video = document.createElement('video');
    video.srcObject = new MediaStream([videoTrack]);
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    // No iPhone/Safari um <video> fora da página não atualiza os frames e o filtro
    // enviava sempre a mesma imagem (câmara "travada"). Fica na página, invisível.
    video.style.cssText =
      'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1;';
    document.body.appendChild(video);
    await video.play().catch(() => undefined);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    this.video = video;
    this.canvas = canvas;
    this.ctx = ctx;
    this.active = true;

    const renderFrame = () => {
      if (!this.active || !this.canvas || !this.ctx || !this.video) return;

      if (this.video.readyState >= 2) {
        // Acompanhar a rotação do telemóvel (retrato/paisagem) para a imagem não ficar esticada
        const vw = this.video.videoWidth;
        const vh = this.video.videoHeight;
        if (vw > 0 && vh > 0 && (this.canvas.width !== vw || this.canvas.height !== vh)) {
          this.canvas.width = vw;
          this.canvas.height = vh;
        }
        const w = this.canvas.width;
        const h = this.canvas.height;
        this.ctx.save();
        if (this.currentFilter === 'grayscale') {
          this.ctx.filter = 'grayscale(100%) contrast(1.08)';
          this.ctx.drawImage(this.video, 0, 0, w, h);
        } else if (this.currentFilter === 'warm') {
          this.ctx.filter = 'sepia(28%) saturate(1.25) brightness(1.04)';
          this.ctx.drawImage(this.video, 0, 0, w, h);
        } else if (this.currentFilter === 'cool') {
          this.ctx.filter = 'hue-rotate(185deg) saturate(0.85) contrast(1.06)';
          this.ctx.drawImage(this.video, 0, 0, w, h);
          this.ctx.filter = 'none';
          this.ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
          this.ctx.fillRect(0, 0, w, h);
        } else if (this.currentFilter === 'blur') {
          // Soft-focus backdrop blur: draws blurred outer frame then crisp oval center portrait
          this.ctx.filter = 'blur(10px)';
          this.ctx.drawImage(this.video, 0, 0, w, h);
          this.ctx.filter = 'none';
          this.ctx.beginPath();
          this.ctx.ellipse(w / 2, h * 0.48, w * 0.28, h * 0.38, 0, 0, Math.PI * 2);
          this.ctx.clip();
          this.ctx.drawImage(this.video, 0, 0, w, h);
        } else {
          this.ctx.filter = 'none';
          this.ctx.drawImage(this.video, 0, 0, w, h);
        }
        this.ctx.restore();
      }
    };

    renderFrame();
    this.stopTicker = createBackgroundTicker(24, renderFrame);
    const stream = canvas.captureStream(24);
    this.outputStream = stream;
    return stream;
  }

  public setFilter(filter: VideoFilterType): void {
    this.currentFilter = filter;
  }

  public getOutputStream(): MediaStream | null {
    return this.outputStream;
  }

  public dispose(): void {
    this.active = false;
    if (this.stopTicker) {
      this.stopTicker();
      this.stopTicker = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video.remove();
      this.video = null;
    }
    this.outputStream?.getTracks().forEach((t) => t.stop());
    this.outputStream = null;
    this.canvas = null;
    this.ctx = null;
  }
}
