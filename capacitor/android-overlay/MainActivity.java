package com.callfoxy.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenSharePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge()
                .getWebView()
                .setWebChromeClient(
                    new BridgeWebChromeClient(getBridge()) {
                        @Override
                        public void onPermissionRequest(final PermissionRequest request) {
                            boolean needsCamera = false;
                            boolean needsAudio = false;
                            String[] resources = request.getResources();
                            if (resources != null) {
                                for (String resource : resources) {
                                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                                        needsCamera = true;
                                    } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                                        needsAudio = true;
                                    }
                                }
                            }

                            boolean cameraGranted =
                                !needsCamera ||
                                ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) ==
                                PackageManager.PERMISSION_GRANTED;
                            boolean audioGranted =
                                !needsAudio ||
                                ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) ==
                                PackageManager.PERMISSION_GRANTED;

                            if (cameraGranted && audioGranted) {
                                runOnUiThread(() -> request.grant(request.getResources()));
                                return;
                            }
                            super.onPermissionRequest(request);
                        }
                    }
                );
        }
    }
}
