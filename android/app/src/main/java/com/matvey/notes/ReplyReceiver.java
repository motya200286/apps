package com.matvey.notes;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import androidx.core.app.RemoteInput;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/** Ответ и отметка о прочтении прямо из шторки уведомлений. */
public class ReplyReceiver extends BroadcastReceiver {
    static final String ACT_REPLY = "com.matvey.notes.REPLY";
    static final String ACT_READ = "com.matvey.notes.READ";
    static final String KEY_TEXT = "reply_text";

    @Override
    public void onReceive(final Context ctx, final Intent intent) {
        final long peer = intent.getLongExtra("peer", 0);
        final String action = intent.getAction();
        if (peer == 0 || action == null) return;
        String txt = "";
        if (ACT_REPLY.equals(action)) {
            Bundle r = RemoteInput.getResultsFromIntent(intent);
            CharSequence cs = r == null ? null : r.getCharSequence(KEY_TEXT);
            txt = cs == null ? "" : cs.toString().trim();
            if (txt.isEmpty()) return;
        }
        final String text = txt;
        final BroadcastReceiver.PendingResult pr = goAsync();
        new Thread(() -> {
            try {
                String token = ctx.getSharedPreferences(VkService.PREFS, Context.MODE_PRIVATE).getString("token", "");
                if (!token.isEmpty()) {
                    String body = "access_token=" + URLEncoder.encode(token, "UTF-8") + "&v=5.199&peer_id=" + peer;
                    String method;
                    if (ACT_REPLY.equals(action)) {
                        method = "messages.send";
                        body += "&random_id=" + (System.nanoTime() & 0x7fffffffL) + "&message=" + URLEncoder.encode(text, "UTF-8");
                    } else {
                        method = "messages.markAsRead";
                    }
                    HttpURLConnection c = (HttpURLConnection) new URL("https://api.vk.com/method/" + method).openConnection();
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(20000);
                    OutputStream os = c.getOutputStream();
                    os.write(body.getBytes("UTF-8"));
                    os.close();
                    c.getResponseCode();
                    c.disconnect();
                }
                VkService.clearPeer(peer);
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel((int) (peer & 0x7fffffff));
            } catch (Exception ignored) {
            } finally {
                pr.finish();
            }
        }).start();
    }
}
