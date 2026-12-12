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

@CapacitorPlugin(name = "AppIdentity")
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
            e.putString("muted", call.getString("muted", "[]"));
            e.putBoolean("quiet", Boolean.TRUE.equals(call.getBoolean("quiet", false)));
            e.putInt("qs", call.getInt("qs", 1380));
            e.putInt("qe", call.getInt("qe", 420));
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

    // ---------- токены в общей папке Download/SWIPER (переживают переустановку) ----------
    private static final String VAULT_NAME = "vault.json";

    private java.io.File vaultFile(String dirType) {
        java.io.File dir = new java.io.File(android.os.Environment.getExternalStoragePublicDirectory(dirType), "SWIPER");
        return new java.io.File(dir, VAULT_NAME);
    }

    private String readStream(java.io.InputStream in) throws Exception {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toString("UTF-8");
    }

    @PluginMethod
    public void vaultWrite(PluginCall call) {
        String data = call.getString("data", "");
        boolean ok = false;
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                android.content.ContentResolver cr = getContext().getContentResolver();
                android.net.Uri coll = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                android.net.Uri found = vaultFind(cr, coll);
                try {
                    if (found == null) {
                        android.content.ContentValues v = new android.content.ContentValues();
                        v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, VAULT_NAME);
                        v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "application/json");
                        v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/SWIPER");
                        found = cr.insert(coll, v);
                    }
                    if (found != null) {
                        java.io.OutputStream os = cr.openOutputStream(found, "wt");
                        if (os != null) { os.write(data.getBytes("UTF-8")); os.close(); ok = true; }
                    }
                } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
        try {
            java.io.File f = vaultFile(android.os.Environment.DIRECTORY_DOWNLOADS);
            f.getParentFile().mkdirs();
            java.io.FileOutputStream os = new java.io.FileOutputStream(f);
            os.write(data.getBytes("UTF-8"));
            os.close();
            ok = true;
        } catch (Exception ignored) { }
        if (ok) call.resolve(); else call.reject("vault write failed");
    }

    private android.net.Uri vaultFind(android.content.ContentResolver cr, android.net.Uri coll) {
        android.database.Cursor q = null;
        try {
            q = cr.query(coll, new String[]{android.provider.MediaStore.MediaColumns._ID},
                    android.provider.MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + android.provider.MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                    new String[]{VAULT_NAME, "Download/SWIPER%"}, null);
            if (q != null && q.moveToFirst()) return android.content.ContentUris.withAppendedId(coll, q.getLong(0));
        } catch (Exception ignored) {
        } finally {
            if (q != null) q.close();
        }
        return null;
    }

    private void vaultCollect(java.util.List<String> out, android.net.Uri coll) {
        android.database.Cursor q = null;
        try {
            android.content.ContentResolver cr = getContext().getContentResolver();
            q = cr.query(coll, new String[]{android.provider.MediaStore.MediaColumns._ID},
                    android.provider.MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?", new String[]{"vault%.json"}, null);
            while (q != null && q.moveToNext()) {
                try {
                    android.net.Uri u = android.content.ContentUris.withAppendedId(coll, q.getLong(0));
                    java.io.InputStream in = cr.openInputStream(u);
                    if (in != null) out.add(readStream(in));
                } catch (Exception ignored) { }
            }
        } catch (Exception ignored) {
        } finally {
            if (q != null) q.close();
        }
    }

    @PluginMethod
    public void vaultRead(PluginCall call) {
        JSObject r = new JSObject();
        r.put("data", "");
        java.util.List<String> all = new java.util.ArrayList<>();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                vaultCollect(all, android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI);
                vaultCollect(all, android.provider.MediaStore.Files.getContentUri("external"));
            }
        } catch (Exception ignored) { }
        String[] types = {android.os.Environment.DIRECTORY_DOWNLOADS, android.os.Environment.DIRECTORY_DOCUMENTS};
        for (String t : types) {
            try {
                java.io.File f = vaultFile(t);
                if (f.exists()) all.add(readStream(new java.io.FileInputStream(f)));
            } catch (Exception ignored) { }
        }
        String best = "";
        long bestT = -1;
        for (String d : all) {
            try {
                org.json.JSONObject o = new org.json.JSONObject(d);
                if (o.optJSONArray("accounts") == null) continue;
                long t = o.optLong("t", 0);
                if (t > bestT) { bestT = t; best = d; }
            } catch (Exception ignored) { }
        }
        r.put("data", best);
        call.resolve(r);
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
