package com.callfoxy.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Base64;
import android.util.DisplayMetrics;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ScreenShareService extends Service {

    public interface CaptureListener {
        void onFrame(String base64Jpeg, int width, int height);
        void onStopped();
    }

    public static final String ACTION_START = "com.callfoxy.app.action.START_SCREEN_SHARE";
    public static final String ACTION_STOP = "com.callfoxy.app.action.STOP_SCREEN_SHARE";
    public static final String EXTRA_MAX_DIMENSION = "maxDimension";
    public static final String EXTRA_FPS = "fps";
    public static final String EXTRA_QUALITY = "quality";

    private static final String CHANNEL_ID = "callfoxy_screen_share";
    private static final int NOTIFICATION_ID = 4107;

    private static final Object PENDING_LOCK = new Object();
    private static int pendingResultCode = 0;

    @Nullable
    private static Intent pendingResultData = null;

    @Nullable
    private static CaptureListener captureListener = null;

    private final Object captureLock = new Object();
    private boolean isStopping = false;

    @Nullable
    private MediaProjection mediaProjection;

    @Nullable
    private MediaProjection.Callback projectionCallback;

    @Nullable
    private VirtualDisplay virtualDisplay;

    @Nullable
    private ImageReader imageReader;

    @Nullable
    private HandlerThread workerThread;

    @Nullable
    private Handler workerHandler;

    @Nullable
    private Bitmap reusableBitmap;

    private int captureWidth = 720;
    private int captureHeight = 1280;
    private int jpegQuality = 65;
    private long minFrameIntervalMs = 66L;
    private long lastFrameTimestampMs = 0L;

    public static void setPendingProjection(int resultCode, Intent data, CaptureListener listener) {
        synchronized (PENDING_LOCK) {
            pendingResultCode = resultCode;
            pendingResultData = data;
            captureListener = listener;
        }
    }

    public static void clearListener() {
        synchronized (PENDING_LOCK) {
            captureListener = null;
        }
    }

    public static void stopRunningService(Context context) {
        Intent stopIntent = new Intent(context, ScreenShareService.class);
        stopIntent.setAction(ACTION_STOP);
        try {
            context.startService(stopIntent);
        } catch (Exception ignored) {
            context.stopService(new Intent(context, ScreenShareService.class));
        }
    }

    public static int[] computeCaptureSize(Context context, int maxDimension) {
        DisplayMetrics metrics = context.getResources().getDisplayMetrics();
        int rawW = Math.max(2, metrics.widthPixels);
        int rawH = Math.max(2, metrics.heightPixels);
        int maxSide = Math.max(rawW, rawH);
        double scale = maxSide > maxDimension ? ((double) maxDimension / (double) maxSide) : 1.0;

        int w = Math.max(2, ((int) Math.round(rawW * scale)) & ~1);
        int h = Math.max(2, ((int) Math.round(rawH * scale)) & ~1);
        return new int[] { w, h, metrics.densityDpi };
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopProjectionAndNotify(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        int maxDimension = intent != null ? intent.getIntExtra(EXTRA_MAX_DIMENSION, 720) : 720;
        int fps = intent != null ? Math.max(5, Math.min(30, intent.getIntExtra(EXTRA_FPS, 15))) : 15;
        jpegQuality = intent != null ? Math.max(30, Math.min(90, intent.getIntExtra(EXTRA_QUALITY, 65))) : 65;
        minFrameIntervalMs = Math.max(33L, 1000L / fps);

        Notification notification = buildForegroundNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        int resultCode;
        Intent resultData;
        synchronized (PENDING_LOCK) {
            resultCode = pendingResultCode;
            resultData = pendingResultData;
            pendingResultData = null;
            pendingResultCode = 0;
        }

        if (resultData == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        startProjection(resultCode, resultData, maxDimension);
        return START_NOT_STICKY;
    }

    private void startProjection(int resultCode, Intent resultData, int maxDimension) {
        stopProjectionAndNotify(false);

        MediaProjectionManager manager =
            (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            stopSelf();
            return;
        }

        MediaProjection projection = manager.getMediaProjection(resultCode, resultData);
        if (projection == null) {
            stopSelf();
            return;
        }

        int[] sizeAndDpi = computeCaptureSize(this, maxDimension);
        captureWidth = sizeAndDpi[0];
        captureHeight = sizeAndDpi[1];
        int densityDpi = sizeAndDpi[2];

        workerThread = new HandlerThread("CallFoxyScreenShare");
        workerThread.start();
        workerHandler = new Handler(workerThread.getLooper());

        projectionCallback = new MediaProjection.Callback() {
            @Override
            public void onStop() {
                stopProjectionAndNotify(true);
                stopSelf();
            }
        };
        projection.registerCallback(projectionCallback, workerHandler);

        imageReader = ImageReader.newInstance(captureWidth, captureHeight, PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(this::handleImageAvailable, workerHandler);

        virtualDisplay = projection.createVirtualDisplay(
            "CallFoxyScreenCapture",
            captureWidth,
            captureHeight,
            densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader.getSurface(),
            null,
            workerHandler
        );

        synchronized (captureLock) {
            isStopping = false;
            mediaProjection = projection;
        }
    }

    private void handleImageAvailable(ImageReader reader) {
        Image image = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null) {
                return;
            }

            long now = SystemClock.elapsedRealtime();
            if (now - lastFrameTimestampMs < minFrameIntervalMs) {
                return;
            }
            lastFrameTimestampMs = now;

            synchronized (captureLock) {
                if (isStopping || mediaProjection == null) {
                    return;
                }
            }

            Image.Plane[] planes = image.getPlanes();
            if (planes == null || planes.length == 0) {
                return;
            }

            Image.Plane plane = planes[0];
            ByteBuffer buffer = plane.getBuffer();
            if (buffer == null) {
                return;
            }

            int width = image.getWidth();
            int height = image.getHeight();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            if (pixelStride <= 0 || width <= 0 || height <= 0) {
                return;
            }

            int rowPadding = rowStride - pixelStride * width;
            int paddedWidth = width + Math.max(0, rowPadding / pixelStride);

            if (
                reusableBitmap == null ||
                reusableBitmap.isRecycled() ||
                reusableBitmap.getWidth() != paddedWidth ||
                reusableBitmap.getHeight() != height
            ) {
                if (reusableBitmap != null && !reusableBitmap.isRecycled()) {
                    reusableBitmap.recycle();
                }
                reusableBitmap = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888);
            }

            buffer.rewind();
            reusableBitmap.copyPixelsFromBuffer(buffer);

            Bitmap outputBitmap = reusableBitmap;
            Bitmap croppedBitmap = null;
            if (paddedWidth != width) {
                croppedBitmap = Bitmap.createBitmap(reusableBitmap, 0, 0, width, height);
                outputBitmap = croppedBitmap;
            }

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            outputBitmap.compress(Bitmap.CompressFormat.JPEG, jpegQuality, baos);
            if (croppedBitmap != null && !croppedBitmap.isRecycled()) {
                croppedBitmap.recycle();
            }

            String base64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            CaptureListener listener;
            synchronized (PENDING_LOCK) {
                listener = captureListener;
            }
            if (listener != null) {
                listener.onFrame(base64, width, height);
            }
        } catch (Exception ignored) {
            // Drop transient frame cleanly without crashing foreground service
        } finally {
            if (image != null) {
                image.close();
            }
        }
    }

    private void stopProjectionAndNotify(boolean notifyListener) {
        synchronized (captureLock) {
            isStopping = true;
        }

        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Exception ignored) {}
            virtualDisplay = null;
        }

        if (imageReader != null) {
            try {
                imageReader.setOnImageAvailableListener(null, null);
                imageReader.close();
            } catch (Exception ignored) {}
            imageReader = null;
        }

        if (mediaProjection != null) {
            try {
                if (projectionCallback != null) {
                    mediaProjection.unregisterCallback(projectionCallback);
                }
            } catch (Exception ignored) {}
            try {
                mediaProjection.stop();
            } catch (Exception ignored) {}
            mediaProjection = null;
        }
        projectionCallback = null;

        if (reusableBitmap != null && !reusableBitmap.isRecycled()) {
            reusableBitmap.recycle();
            reusableBitmap = null;
        }

        if (workerThread != null) {
            workerThread.quitSafely();
            workerThread = null;
            workerHandler = null;
        }

        if (notifyListener) {
            CaptureListener listener;
            synchronized (PENDING_LOCK) {
                listener = captureListener;
                captureListener = null;
            }
            if (listener != null) {
                listener.onStopped();
            }
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Partilha de Ecrã CallFoxy",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Notificação ativa durante a partilha de ecrã numa chamada.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildForegroundNotification() {
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openAppIntent, pendingFlags);

        Intent stopIntent = new Intent(this, ScreenShareService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPendingIntent = PendingIntent.getService(this, 1, stopIntent, pendingFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("CallFoxy")
            .setContentText("Partilha de ecrã ativa na chamada")
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setOngoing(true)
            .setContentIntent(contentIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Parar", stopPendingIntent)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    @Override
    public void onDestroy() {
        stopProjectionAndNotify(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
