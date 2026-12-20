package com.jugu.tlog;

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.List;

/**
 * T-Log Android shell.
 *
 * T-Log is a local-first travel archive: the user picks travel photos through the WebView's
 * <input type="file">, and the web app (exifr) reads EXIF date/GPS from the original files.
 * To make the photo location actually available on Android 10+:
 *   1. Ask for READ_MEDIA_IMAGES (Android 13+) / READ_EXTERNAL_STORAGE (Android 12-) and
 *      ACCESS_MEDIA_LOCATION at app start.
 *   2. Wrap Capacitor's file chooser so every returned content:// URI is marked with
 *      MediaStore.setRequireOriginal(...); without it Android redacts the GPS EXIF even when
 *      ACCESS_MEDIA_LOCATION is granted.
 */
public class MainActivity extends BridgeActivity {

    private static final int REQUEST_MEDIA_PERMISSIONS = 4201;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        requestMediaPermissions();
        installMediaLocationFileChooser();
    }

    /** Runtime request for the photo/media permissions T-Log uses to import the user's own photos. */
    private void requestMediaPermissions() {
        List<String> needed = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            addIfNotGranted(needed, Manifest.permission.READ_MEDIA_IMAGES);
        } else {
            addIfNotGranted(needed, Manifest.permission.READ_EXTERNAL_STORAGE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            addIfNotGranted(needed, Manifest.permission.ACCESS_MEDIA_LOCATION);
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), REQUEST_MEDIA_PERMISSIONS);
        }
    }

    private void addIfNotGranted(List<String> out, String permission) {
        if (ContextCompat.checkSelfPermission(this, permission) != PackageManager.PERMISSION_GRANTED) {
            out.add(permission);
        }
    }

    /**
     * Capacitor's default BridgeWebChromeClient hands the picked content:// URI straight back to
     * the WebView, which loses EXIF location on Android 10+. Re-install it with a wrapper that
     * upgrades the picked URIs to "require original" before the page reads them.
     */
    private void installMediaLocationFileChooser() {
        Bridge bridge = getBridge();
        if (bridge == null || bridge.getWebView() == null) return;

        bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public boolean onShowFileChooser(
                WebView webView,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams
            ) {
                ValueCallback<Uri[]> wrapped = uris -> {
                    if (uris != null) {
                        for (int i = 0; i < uris.length; i++) {
                            uris[i] = requireOriginalLocation(uris[i]);
                        }
                    }
                    filePathCallback.onReceiveValue(uris);
                };
                return super.onShowFileChooser(webView, wrapped, fileChooserParams);
            }
        });
    }

    private Uri requireOriginalLocation(Uri uri) {
        if (uri == null) return null;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return uri;
        if (!"content".equals(uri.getScheme())) return uri;
        boolean granted =
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_MEDIA_LOCATION) ==
            PackageManager.PERMISSION_GRANTED;
        if (!granted) return uri;
        try {
            return MediaStore.setRequireOriginal(uri);
        } catch (Exception e) {
            // Non-MediaStore content URI: keep the original URI untouched.
            return uri;
        }
    }
}
