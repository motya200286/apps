package com.matvey.notes;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.Manifest;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.hardware.Camera;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.WindowManager;
import androidx.core.content.FileProvider;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

import android.app.Dialog;
import android.graphics.Color;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppIdentity", permissions = {@Permission(strings = {Manifest.permission.CAMERA}, alias = "camera")})
public class AppIdentityPlugin extends Plugin {
    // ---------- фоновая служба ----------
    @PluginMethod
    public void syncConfig(PluginCall call) {
        android.content.Context c = getContext();
        boolean notif = Boolean.TRUE.equals(call.getBoolean("notif", false));
        String sched = call.getString("sched", "[]");
        boolean has = sched != null && sched.length() > 2;
        boolean run = (notif || has) && !call.getString("token", "").isEmpty();
        synchronized (VkService.LOCK) {
            android.content.SharedPreferences.Editor e = c.getSharedPreferences(VkService.PREFS, android.content.Context.MODE_PRIVATE).edit();
            e.putString("token", call.getString("token", ""));
            e.putBoolean("notif", notif);
            e.putString("mode", call.getString("mode", "all"));
            e.putString("pinned", call.getString("pinned", "[]"));
            e.putString("sched", sched == null ? "[]" : sched);
            e.putBoolean("run", run);
            e.apply();
        }
        try {
            Intent i = new Intent(c, VkService.class);
            if (run) androidx.core.content.ContextCompat.startForegroundService(c, i);
            else c.stopService(i);
        } catch (Exception ex) { }
        call.resolve();
    }

    @PluginMethod
    public void getSchedDone(PluginCall call) {
        String s;
        synchronized (VkService.LOCK) {
            android.content.SharedPreferences p = getContext().getSharedPreferences(VkService.PREFS, android.content.Context.MODE_PRIVATE);
            s = p.getString("done", "[]");
            if (s.length() > 2) p.edit().putString("done", "[]").apply();
        }
        JSObject o = new JSObject();
        o.put("done", s);
        call.resolve(o);
    }

    @PluginMethod
    public void ignoreBattery(PluginCall call) {
        try {
            Intent i = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("unsupported");
        }
    }

    @PluginMethod
    public void setSecure(PluginCall call) {
        getActivity().runOnUiThread(() -> getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE));
        call.resolve();
    }

    // ---------- фото нарушителя ----------
    @PluginMethod
    public void requestCamera(PluginCall call) {
        if (getPermissionState("camera") == com.getcapacitor.PermissionState.GRANTED) {
            JSObject o = new JSObject(); o.put("granted", true); call.resolve(o); return;
        }
        requestPermissionForAlias("camera", call, "cameraCb");
    }

    @PermissionCallback
    private void cameraCb(PluginCall call) {
        JSObject o = new JSObject();
        o.put("granted", getPermissionState("camera") == com.getcapacitor.PermissionState.GRANTED);
        call.resolve(o);
    }

    @PluginMethod
    public void captureFront(final PluginCall call) {
        if (getPermissionState("camera") != com.getcapacitor.PermissionState.GRANTED) { call.reject("no permission"); return; }
        new Thread(() -> {
            Camera cam = null;
            try {
                int id = -1;
                Camera.CameraInfo info = new Camera.CameraInfo();
                for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                    Camera.getCameraInfo(i, info);
                    if (info.facing == Camera.CameraInfo.CAMERA_FACING_FRONT) { id = i; break; }
                }
                if (id < 0) { call.reject("no front camera"); return; }
                cam = Camera.open(id);
                cam.setPreviewTexture(new SurfaceTexture(10));
                cam.startPreview();
                Thread.sleep(700);
                final Camera c = cam;
                final int orient = info.orientation;
                final Object lock = new Object();
                final boolean[] done = {false};
                c.takePicture(null, null, (data, camera) -> {
                    try { saveIntruder(data, orient); } catch (Exception ignored) { }
                    synchronized (lock) { done[0] = true; lock.notifyAll(); }
                });
                synchronized (lock) { if (!done[0]) lock.wait(4000); }
                call.resolve();
            } catch (Exception e) {
                call.reject("capture failed");
            } finally {
                try { if (cam != null) { cam.stopPreview(); cam.release(); } } catch (Exception ignored) { }
            }
        }).start();
    }

    private void saveIntruder(byte[] data, int orient) throws Exception {
        Bitmap bmp = BitmapFactory.decodeByteArray(data, 0, data.length);
        Matrix m = new Matrix();
        m.postRotate(orient);
        m.postScale(-1, 1);
        Bitmap out = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        String name = "intruder_" + System.currentTimeMillis() + ".jpg";
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, name);
            v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Intruders");
            Uri uri = ctx.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return;
            try (OutputStream os = ctx.getContentResolver().openOutputStream(uri)) { out.compress(Bitmap.CompressFormat.JPEG, 90, os); }
        } else {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Intruders");
            dir.mkdirs();
            File f = new File(dir, name);
            try (FileOutputStream os = new FileOutputStream(f)) { out.compress(Bitmap.CompressFormat.JPEG, 90, os); }
            android.media.MediaScannerConnection.scanFile(ctx, new String[]{f.getAbsolutePath()}, new String[]{"image/jpeg"}, null);
        }
    }

    // ---------- ярлык чата ----------
    @PluginMethod
    public void pinChatShortcut(PluginCall call) {
        String label = call.getString("label", "Чат");
        long peer = call.getLong("peer", 0L);
        if (peer == 0 || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) { call.reject("unsupported"); return; }
        ShortcutManager sm = getContext().getSystemService(ShortcutManager.class);
        if (sm == null || !sm.isRequestPinShortcutSupported()) { call.reject("unsupported"); return; }
        Intent i = new Intent(getContext(), MainActivity.class);
        i.setAction(Intent.ACTION_MAIN);
        i.putExtra("peer", peer);
        int res = getContext().getResources().getIdentifier("ic_launcher", "mipmap", getContext().getPackageName());
        ShortcutInfo info = new ShortcutInfo.Builder(getContext(), "chat_" + peer)
                .setShortLabel(label).setLongLabel(label)
                .setIcon(Icon.createWithResource(getContext(), res)).setIntent(i).build();
        sm.requestPinShortcut(info, null);
        call.resolve();
    }

    @PluginMethod
    public void getLaunchPeer(PluginCall call) {
        Intent i = getActivity().getIntent();
        JSObject o = new JSObject();
        long peer = i != null ? i.getLongExtra("peer", 0L) : 0L;
        if (peer != 0) { o.put("peer", peer); i.removeExtra("peer"); }
        call.resolve(o);
    }

    // ---------- обновление ----------
    @PluginMethod
    public void installUpdate(final PluginCall call) {
        final String url = call.getString("url", "");
        final String token = call.getString("token", "");
        final long size = call.getLong("size", 0L);
        final String sha = call.getString("sha256", "");
        if (url.isEmpty()) { call.reject("no url"); return; }
        new Thread(() -> {
            try {
                String cur = url;
                HttpURLConnection c = null;
                for (int hop = 0; hop < 5; hop++) {
                    c = (HttpURLConnection) new URL(cur).openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(20000); c.setReadTimeout(60000);
                    if (hop == 0) {
                        c.setRequestProperty("Accept", "application/octet-stream");
                        if (!token.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + token);
                    }
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400) { cur = c.getHeaderField("Location"); c.disconnect(); continue; }
                    if (code != 200) { call.reject("HTTP " + code); return; }
                    break;
                }
                File dir = new File(getContext().getCacheDir(), "updates");
                dir.mkdirs();
                File apk = new File(dir, "update.apk");
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long total = 0;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[65536]; int n;
                    while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); md.update(buf, 0, n); total += n; }
                }
                if (size > 0 && total != size) { apk.delete(); call.reject("размер файла не совпал"); return; }
                if (!sha.isEmpty()) {
                    StringBuilder sb = new StringBuilder();
                    for (byte b : md.digest()) sb.append(String.format("%02x", b));
                    if (!sb.toString().equalsIgnoreCase(sha)) { apk.delete(); call.reject("контрольная сумма не совпала"); return; }
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "ошибка загрузки" : e.getMessage());
            }
        }).start();
    }
}
