import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNativeCapacitor } from '../config/api';

export interface ScreenShareStartOptions {
  maxDimension?: number;
  fps?: number;
  quality?: number;
}

export interface ScreenShareStartResult {
  width: number;
  height: number;
}

export interface ScreenShareFrameEvent {
  base64: string;
  width: number;
  height: number;
}

export interface ScreenSharePluginInterface {
  startCapture(options?: ScreenShareStartOptions): Promise<ScreenShareStartResult>;
  stopCapture(): Promise<void>;
  addListener(
    eventName: 'frame',
    listenerFunc: (event: ScreenShareFrameEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(eventName: 'stopped', listenerFunc: () => void): Promise<PluginListenerHandle>;
}

const ScreenShare = registerPlugin<ScreenSharePluginInterface>('ScreenShare');

let activeNativeCleanup: ((notifyPlugin: boolean) => Promise<void>) | null = null;

async function decodeJpegBase64(base64: string): Promise<CanvasImageSource> {
  const dataUrl = `data:image/jpeg;base64,${base64}`;
  if (typeof createImageBitmap === 'function') {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return createImageBitmap(blob);
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode screen frame'));
    img.src = dataUrl;
  });
}

function closeDecodedSource(source: CanvasImageSource) {
  if ('close' in source && typeof source.close === 'function') {
    source.close();
  }
}

export async function stopNativeScreenShare(): Promise<void> {
  if (activeNativeCleanup) {
    await activeNativeCleanup(true);
    return;
  }
  if (isNativeCapacitor()) {
    await ScreenShare.stopCapture().catch(() => undefined);
  }
}

export async function startNativeScreenShareStream(
  onStopped?: () => void
): Promise<MediaStream> {
  if (!isNativeCapacitor()) {
    throw new Error('Native screen sharing is only available in the Android app.');
  }

  if (activeNativeCleanup) {
    await activeNativeCleanup(true);
  }

  const fps = 15;
  const streamCanvas = document.createElement('canvas');
  streamCanvas.width = 720;
  streamCanvas.height = 1280;
  const streamCtx = streamCanvas.getContext('2d');

  const backingCanvas = document.createElement('canvas');
  backingCanvas.width = 720;
  backingCanvas.height = 1280;
  const backingCtx = backingCanvas.getContext('2d');

  if (streamCtx && backingCtx) {
    backingCtx.fillStyle = '#0B0C10';
    backingCtx.fillRect(0, 0, backingCanvas.width, backingCanvas.height);
    streamCtx.drawImage(backingCanvas, 0, 0);
  }

  let disposed = false;
  let decoding = false;
  let pendingFrame: ScreenShareFrameEvent | null = null;
  let lastDrawAt = Date.now();
  let frameListener: PluginListenerHandle | null = null;
  let stoppedListener: PluginListenerHandle | null = null;
  let keepaliveTimer: number | null = null;

  const renderFrame = async (frame: ScreenShareFrameEvent) => {
    if (disposed || !streamCtx || !backingCtx) return;
    if (decoding) {
      pendingFrame = frame;
      return;
    }
    decoding = true;
    try {
      const source = await decodeJpegBase64(frame.base64);
      if (disposed) {
        closeDecodedSource(source);
        return;
      }
      const nextWidth = Math.max(2, frame.width || backingCanvas.width);
      const nextHeight = Math.max(2, frame.height || backingCanvas.height);
      if (streamCanvas.width !== nextWidth || streamCanvas.height !== nextHeight) {
        streamCanvas.width = nextWidth;
        streamCanvas.height = nextHeight;
        backingCanvas.width = nextWidth;
        backingCanvas.height = nextHeight;
      }
      backingCtx.drawImage(source, 0, 0, nextWidth, nextHeight);
      streamCtx.drawImage(backingCanvas, 0, 0, nextWidth, nextHeight);
      closeDecodedSource(source);
      lastDrawAt = Date.now();
    } catch {
      // Skip corrupted/dropped frame cleanly
    } finally {
      decoding = false;
      if (!disposed && pendingFrame) {
        const queued = pendingFrame;
        pendingFrame = null;
        void renderFrame(queued);
      }
    }
  };

  const cleanup = async (notifyPlugin: boolean) => {
    if (disposed) return;
    disposed = true;
    activeNativeCleanup = null;
    pendingFrame = null;
    if (keepaliveTimer !== null) {
      window.clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
    if (frameListener) {
      await frameListener.remove().catch(() => undefined);
      frameListener = null;
    }
    if (stoppedListener) {
      await stoppedListener.remove().catch(() => undefined);
      stoppedListener = null;
    }
    if (notifyPlugin) {
      await ScreenShare.stopCapture().catch(() => undefined);
    }
  };

  activeNativeCleanup = cleanup;

  try {
    frameListener = await ScreenShare.addListener('frame', (frame) => {
      void renderFrame(frame);
    });
    stoppedListener = await ScreenShare.addListener('stopped', () => {
      void cleanup(false).then(() => {
        onStopped?.();
      });
    });

    const result = await ScreenShare.startCapture({
      maxDimension: 720,
      fps,
      quality: 65,
    });

    if (disposed) {
      throw new Error('Screen sharing was stopped before initialization completed.');
    }

    if (result?.width && result?.height && streamCtx && backingCtx) {
      streamCanvas.width = result.width;
      streamCanvas.height = result.height;
      backingCanvas.width = result.width;
      backingCanvas.height = result.height;
      backingCtx.fillStyle = '#0B0C10';
      backingCtx.fillRect(0, 0, result.width, result.height);
      streamCtx.drawImage(backingCanvas, 0, 0);
    }

    // Re-paint cached frame periodically so WebRTC keeps sending keyframes on static screens
    keepaliveTimer = window.setInterval(() => {
      if (disposed || !streamCtx) return;
      if (Date.now() - lastDrawAt >= 400) {
        streamCtx.drawImage(backingCanvas, 0, 0);
        lastDrawAt = Date.now();
      }
    }, 450);

    const stream = streamCanvas.captureStream(fps);
    const track = stream.getVideoTracks()[0];
    if (track) {
      track.addEventListener('ended', () => {
        void cleanup(true);
      });
    }
    return stream;
  } catch (err) {
    await cleanup(false);
    throw err;
  }
}
