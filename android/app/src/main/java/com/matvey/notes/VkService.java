package com.matvey.notes;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.HashMap;
import java.util.Map;

/** Фоновая служба: Long Poll для уведомлений и отправка отложенных сообщений. */
public class VkService extends Service {
    static final String PREFS = "vkd_native";
    static final Object LOCK = new Object();
    static volatile boolean visible = false;
    private static final String V = "5.199";
    private static final String CH_BG = "vkd_bg";
    private static final String CH_MSG = "vkd_msgs";

    private volatile boolean running = false;
    private Thread pollThread;
    private Thread schedThread;
    private final Map<Long, String> names = new HashMap<>();

    private SharedPreferences pref() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        createChannels();
        Notification n = new NotificationCompat.Builder(this, CH_BG)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("SWIPER")
                .setContentText("Получение сообщений и отложенная отправка")
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setOngoing(true)
                .build();
        try {
            ServiceCompat.startForeground(this, 1, n, Build.VERSION.SDK_INT >= 34 ? (1 << 30) : 0);
        } catch (Exception e) {
            try { startForeground(1, n); } catch (Exception ignored) { }
        }
        if (!running) {
            running = true;
            pollThread = new Thread(this::pollLoop, "vkd-poll");
            schedThread = new Thread(this::schedLoop, "vkd-sched");
            pollThread.start();
            schedThread.start();
        }
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        try {
            if (pref().getBoolean("run", false)) {
                Intent i = new Intent(getApplicationContext(), VkService.class);
                int pf = PendingIntent.FLAG_ONE_SHOT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
                PendingIntent pi = Build.VERSION.SDK_INT >= 26
                        ? PendingIntent.getForegroundService(getApplicationContext(), 7, i, pf)
                        : PendingIntent.getService(getApplicationContext(), 7, i, pf);
                android.app.AlarmManager am = (android.app.AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (am != null) am.set(android.app.AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 1500, pi);
            }
        } catch (Exception ignored) { }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        if (pollThread != null) pollThread.interrupt();
        if (schedThread != null) schedThread.interrupt();
        super.onDestroy();
    }

    private void createChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel bg = new NotificationChannel(CH_BG, "Работа в фоне", NotificationManager.IMPORTANCE_MIN);
        bg.setShowBadge(false);
        nm.createNotificationChannel(bg);
        NotificationChannel m = new NotificationChannel(CH_MSG, "Сообщения", NotificationManager.IMPORTANCE_HIGH);
        nm.createNotificationChannel(m);
    }

    // ---------- сеть ----------
    private String http(String url, String body, int timeout) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(timeout);
        c.setRequestProperty("User-Agent", "SWIPER/1.0");
        if (body != null) {
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            try (OutputStream os = c.getOutputStream()) {
                os.write(body.getBytes("UTF-8"));
            }
        }
        InputStream in = c.getResponseCode() >= 400 ? c.getErrorStream() : c.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while (in != null && (n = in.read(buf)) > 0) out.write(buf, 0, n);
        c.disconnect();
        return out.toString("UTF-8");
    }

    private JSONObject api(String method, String params) throws Exception {
        String token = pref().getString("token", "");
        String body = "access_token=" + URLEncoder.encode(token, "UTF-8") + "&v=" + V + (params.isEmpty() ? "" : "&" + params);
        return new JSONObject(http("https://api.vk.com/method/" + method, body, 30000));
    }

    // ---------- Long Poll ----------
    private void pollLoop() {
        String server = null, key = null, ts = null;
        int fails = 0;
        while (running) {
            try {
                SharedPreferences p = pref();
                if (p.getString("token", "").isEmpty() || !p.getBoolean("notif", false)) {
                    server = null;
                    Thread.sleep(6000);
                    continue;
                }
                if (server == null) {
                    JSONObject r = api("messages.getLongPollServer", "lp_version=3&need_pts=0").optJSONObject("response");
                    if (r == null) {
                        Thread.sleep(15000);
                        continue;
                    }
                    server = r.getString("server");
                    key = r.getString("key");
                    ts = String.valueOf(r.get("ts"));
                }
                String url = "https://" + server + "?act=a_check&key=" + key + "&ts=" + ts + "&wait=25&mode=2&version=3";
                JSONObject d = new JSONObject(http(url, null, 40000));
                if (d.has("failed")) {
                    if (d.optInt("failed") == 1 && d.has("ts")) ts = String.valueOf(d.get("ts"));
                    else server = null;
                    continue;
                }
                ts = String.valueOf(d.get("ts"));
                JSONArray ups = d.optJSONArray("updates");
                if (ups != null) {
                    for (int i = 0; i < ups.length(); i++) {
                        try { handle(ups.optJSONArray(i)); } catch (Exception ignored) { }
                    }
                }
                fails = 0;
            } catch (InterruptedException e) {
                return;
            } catch (Exception e) {
                server = null;
                fails++;
                try { Thread.sleep(Math.min(60000, 3000L * fails)); } catch (InterruptedException ie) { return; }
            }
        }
    }

    private static String decode(String s) {
        if (s == null) return "";
        return s.replace("<br>", "\n").replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");
    }

    private void handle(JSONArray u) throws Exception {
        if (u == null || u.optInt(0) != 4) return;
        int flags = u.optInt(2);
        if ((flags & 2) != 0) return;
        if (visible) return;
        long peer = u.optLong(3);
        SharedPreferences p = pref();
        JSONArray muted = new JSONArray(p.getString("muted", "[]"));
        for (int i = 0; i < muted.length(); i++) if (muted.optLong(i) == peer) return;
        boolean isPin = false;
        JSONArray pins = new JSONArray(p.getString("pinned", "[]"));
        for (int i = 0; i < pins.length(); i++) if (pins.optLong(i) == peer) isPin = true;
        String md = p.getString("mode", "all");
        if (("pinned".equals(md) || "fav".equals(md)) && !isPin) return;
        if (p.getBoolean("quiet", false) && !isPin) {
            java.util.Calendar cal = java.util.Calendar.getInstance();
            int now = cal.get(java.util.Calendar.HOUR_OF_DAY) * 60 + cal.get(java.util.Calendar.MINUTE);
            int qs = p.getInt("qs", 1380), qe = p.getInt("qe", 420);
            boolean inq = qs <= qe ? (now >= qs && now < qe) : (now >= qs || now < qe);
            if (inq) return;
        }
        String text = decode(u.optString(5, ""));
        JSONObject att = u.optJSONObject(7);
        if (text.isEmpty()) text = (att != null && att.length() > 0) ? "Вложение" : "Сообщение";
        JSONObject extra = u.optJSONObject(6);
        if (peer > 2000000000L && extra != null && extra.has("from")) {
            long from = extra.optLong("from");
            if (from > 0) text = firstName(from) + ": " + text;
        }
        String title = nameOf(peer);
        Intent open = new Intent(this, MainActivity.class);
        open.setAction(Intent.ACTION_MAIN);
        open.putExtra("peer", peer);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int pf = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, (int) (peer & 0x7fffffff), open, pf);
        java.util.List<String> lines;
        synchronized (HIST) {
            lines = HIST.get(peer);
            if (lines == null) { lines = new java.util.ArrayList<>(); HIST.put(peer, lines); }
            lines.add(text);
            while (lines.size() > 6) lines.remove(0);
            text = android.text.TextUtils.join("\n", lines);
        }
        int cnt = lines.size();
        String last = lines.get(cnt - 1);
        int pfm = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        int pfi = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent ri = new Intent(this, ReplyReceiver.class).setAction(ReplyReceiver.ACT_REPLY).putExtra("peer", peer);
        androidx.core.app.RemoteInput rin = new androidx.core.app.RemoteInput.Builder(ReplyReceiver.KEY_TEXT).setLabel("Ответить").build();
        NotificationCompat.Action reply = new NotificationCompat.Action.Builder(android.R.drawable.ic_menu_send, "Ответить",
                PendingIntent.getBroadcast(this, (int) (peer & 0x7fffffff), ri, pfm)).addRemoteInput(rin).setAllowGeneratedReplies(true).build();
        Intent rd = new Intent(this, ReplyReceiver.class).setAction(ReplyReceiver.ACT_READ).putExtra("peer", peer);
        NotificationCompat.Action read = new NotificationCompat.Action.Builder(android.R.drawable.ic_menu_view, "Прочитано",
                PendingIntent.getBroadcast(this, (int) ((peer & 0x7fffffff) ^ 0x1234567), rd, pfi)).build();
        Notification n = new NotificationCompat.Builder(this, CH_MSG)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(last)
                .setSubText(cnt > 1 ? cnt + " новых" : null)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setGroup("vkd_group")
                .setAutoCancel(true)
                .setOnlyAlertOnce(false)
                .addAction(reply)
                .addAction(read)
                .setContentIntent(pi)
                .build();
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify((int) (peer & 0x7fffffff), n);
            int chats;
            synchronized (HIST) { chats = HIST.size(); }
            if (chats > 1) {
                Notification sum = new NotificationCompat.Builder(this, CH_MSG)
                        .setSmallIcon(android.R.drawable.stat_notify_chat)
                        .setContentTitle("SWIPER")
                        .setContentText("Новые сообщения: " + chats + " чата")
                        .setGroup("vkd_group")
                        .setGroupSummary(true)
                        .setAutoCancel(true)
                        .setContentIntent(PendingIntent.getActivity(this, 7, new Intent(this, MainActivity.class), pfi))
                        .build();
                nm.notify(2, sum);
            }
        }
    }

    static final Map<Long, java.util.List<String>> HIST = new HashMap<>();

    static void clearPeer(long peer) {
        synchronized (HIST) { HIST.remove(peer); }
    }

    private String firstName(long id) {
        String n = nameOf(id);
        int i = n.indexOf(' ');
        return i > 0 ? n.substring(0, i) : n;
    }

    private String nameOf(long peer) {
        String c = names.get(peer);
        if (c != null) return c;
        String res = "Новое сообщение";
        try {
            if (peer > 2000000000L) {
                JSONObject r = api("messages.getConversationsById", "peer_ids=" + peer);
                JSONArray items = r.getJSONObject("response").optJSONArray("items");
                if (items != null && items.length() > 0) {
                    JSONObject cs = items.getJSONObject(0).optJSONObject("chat_settings");
                    if (cs != null && !cs.optString("title").isEmpty()) res = cs.optString("title");
                }
            } else if (peer > 0) {
                JSONArray a = api("users.get", "user_ids=" + peer).optJSONArray("response");
                if (a != null && a.length() > 0) {
                    JSONObject o = a.getJSONObject(0);
                    res = (o.optString("first_name") + " " + o.optString("last_name")).trim();
                }
            } else if (peer < 0) {
                JSONObject r = api("groups.getById", "group_id=" + (-peer));
                Object resp = r.opt("response");
                JSONArray a = null;
                if (resp instanceof JSONArray) a = (JSONArray) resp;
                else if (resp instanceof JSONObject) a = ((JSONObject) resp).optJSONArray("groups");
                if (a != null && a.length() > 0) res = a.getJSONObject(0).optString("name", res);
            }
        } catch (Exception ignored) { }
        if (names.size() > 500) names.clear();
        names.put(peer, res);
        return res;
    }

    // ---------- отложенные сообщения ----------
    private void schedLoop() {
        while (running) {
            try {
                checkSched();
                Thread.sleep(8000);
            } catch (InterruptedException e) {
                return;
            } catch (Exception e) {
                try { Thread.sleep(10000); } catch (InterruptedException ie) { return; }
            }
        }
    }

    private void checkSched() throws Exception {
        SharedPreferences p = pref();
        if (p.getString("token", "").isEmpty()) return;
        JSONArray arr;
        synchronized (LOCK) { arr = new JSONArray(p.getString("sched", "[]")); }
        long now = System.currentTimeMillis() / 1000;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null || o.optLong("at") > now) continue;
            long id = o.optLong("id");
            String params = "peer_id=" + o.optLong("peer") + "&random_id=" + id + "&message=" + URLEncoder.encode(o.optString("text"), "UTF-8");
            JSONObject r = api("messages.send", params);
            boolean ok = r.has("response");
            int code = r.optJSONObject("error") != null ? r.optJSONObject("error").optInt("error_code") : 0;
            if (!ok && (code == 6 || code == 9 || code == 10)) continue; // временная ошибка, повторим позже
            finish(id, ok, ok ? "" : (r.optJSONObject("error") != null ? r.optJSONObject("error").optString("error_msg") : "ошибка"));
        }
    }

    private void finish(long id, boolean ok, String err) throws Exception {
        synchronized (LOCK) {
            SharedPreferences p = pref();
            JSONArray arr = new JSONArray(p.getString("sched", "[]"));
            JSONArray keep = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && o.optLong("id") != id) keep.put(o);
            }
            JSONArray done = new JSONArray(p.getString("done", "[]"));
            JSONObject d = new JSONObject();
            d.put("id", id);
            d.put("ok", ok);
            d.put("err", err);
            done.put(d);
            p.edit().putString("sched", keep.toString()).putString("done", done.toString()).apply();
        }
    }
}
