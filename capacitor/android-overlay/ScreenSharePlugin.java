package com.callfoxy.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ScreenShare")
public class ScreenSharePlugin extends Plugin {

    private int requestedMaxDimension = 720;
    private int requestedFps = 15;
    private int requestedQuality = 65;

    @PluginMethod
    public void startCapture(PluginCall call) {
        requestedMaxDimension = call.getInt("maxDimension", 720);
        requestedFps = call.getInt("fps", 15);
        requestedQuality = call.getInt("quality", 65);

        MediaProjectionManager projectionManager =
            (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (projectionManager == null) {
            call.reject("MediaProjection is not supported on this device.", "UNSUPPORTED");
            return;
        }

        Intent captureIntent = projectionManager.createScreenCaptureIntent();
        startActivityForResult(call, captureIntent, "handleMediaProjectionResult");
    }

    @ActivityCallback
    private void handleMediaProjectionResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Screen share permission denied.", "PERMISSION_DENIED");
            return;
        }

        final int resultCode = result.getResultCode();
        final Intent data = result.getData();

        ScreenShareService.setPendingProjection(
            resultCode,
            data,
            new ScreenShareService.CaptureListener() {
                @Override
                public void onFrame(String base64Jpeg, int width, int height) {
                    JSObject frame = new JSObject();
                    frame.put("base64", base64Jpeg);
                    frame.put("width", width);
                    frame.put("height", height);
                    notifyListeners("frame", frame);
                }

                @Override
                public void onStopped() {
                    notifyListeners("stopped", new JSObject());
                }
            }
        );

        Intent serviceIntent = new Intent(getContext(), ScreenShareService.class);
        serviceIntent.setAction(ScreenShareService.ACTION_START);
        serviceIntent.putExtra(ScreenShareService.EXTRA_MAX_DIMENSION, requestedMaxDimension);
        serviceIntent.putExtra(ScreenShareService.EXTRA_FPS, requestedFps);
        serviceIntent.putExtra(ScreenShareService.EXTRA_QUALITY, requestedQuality);
        ContextCompat.startForegroundService(getContext(), serviceIntent);

        int[] dimensions = ScreenShareService.computeCaptureSize(getContext(), requestedMaxDimension);
        JSObject response = new JSObject();
        response.put("width", dimensions[0]);
        response.put("height", dimensions[1]);
        call.resolve(response);
    }

    @PluginMethod
    public void stopCapture(PluginCall call) {
        ScreenShareService.clearListener();
        ScreenShareService.stopRunningService(getContext());
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        ScreenShareService.clearListener();
        ScreenShareService.stopRunningService(getContext());
        super.handleOnDestroy();
    }
}
