package com.matvey.zp;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONException;

@CapacitorPlugin(name = "SmsQueue", permissions = {
    @Permission(strings = {Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS}, alias = "sms")
})
public class SmsQueuePlugin extends Plugin {
    private JSObject state() {
        JSObject o = new JSObject();
        o.put("granted", getPermissionState("sms") == PermissionState.GRANTED);
        return o;
    }

    @PluginMethod
    public void check(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void ask(PluginCall call) {
        requestPermissionForAlias("sms", call, "done");
    }

    @PermissionCallback
    private void done(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void drain(PluginCall call) {
        String q;
        synchronized (SmsReceiver.class) {
            SharedPreferences p = getContext().getSharedPreferences("zp", 0);
            q = p.getString("q", "[]");
            p.edit().putString("q", "[]").apply();
        }
        JSObject o = new JSObject();
        try {
            o.put("items", new JSArray(q));
        } catch (JSONException e) {
            o.put("items", new JSArray());
        }
        call.resolve(o);
    }

    @PluginMethod
    public void inbox(PluginCall call) {
        int days = call.getInt("days", 90);
        long since = System.currentTimeMillis() - days * 86400000L;
        JSArray arr = new JSArray();
        try (Cursor cur = getContext().getContentResolver().query(
                Uri.parse("content://sms/inbox"),
                new String[]{"address", "body", "date"},
                "date>?", new String[]{String.valueOf(since)}, "date ASC")) {
            while (cur != null && cur.moveToNext()) {
                String a = cur.getString(0);
                if (a != null && a.endsWith("900")) {
                    JSObject o = new JSObject();
                    o.put("t", cur.getString(1));
                    o.put("ts", cur.getLong(2));
                    arr.put(o);
                }
            }
        } catch (Exception e) {
            call.reject("inbox failed");
            return;
        }
        JSObject r = new JSObject();
        r.put("items", arr);
        call.resolve(r);
    }

    @PluginMethod
    public void notifCheck(PluginCall call) {
        String s = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        JSObject o = new JSObject();
        o.put("enabled", s != null && s.contains(getContext().getPackageName()));
        call.resolve(o);
    }

    @PluginMethod
    public void notifOpen(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }
}
