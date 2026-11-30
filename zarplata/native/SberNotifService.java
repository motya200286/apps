package com.matvey.zp;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONArray;
import org.json.JSONObject;

public class SberNotifService extends NotificationListenerService {
    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (!"ru.sberbankmobile".equals(sbn.getPackageName())) return;
            Bundle e = sbn.getNotification().extras;
            CharSequence title = e.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence text = e.getCharSequence(Notification.EXTRA_BIG_TEXT);
            if (text == null) text = e.getCharSequence(Notification.EXTRA_TEXT);
            if (text == null) return;
            String body = (title == null ? "" : title + " ") + text;
            synchronized (SmsReceiver.class) {
                SharedPreferences p = getSharedPreferences("zp", 0);
                JSONArray a = new JSONArray(p.getString("q", "[]"));
                JSONObject o = new JSONObject();
                o.put("t", body);
                o.put("ts", System.currentTimeMillis());
                o.put("s", "push");
                a.put(o);
                p.edit().putString("q", a.toString()).apply();
            }
        } catch (Exception ex) {
        }
    }
}
