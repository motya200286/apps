package com.matvey.zp;

import android.Manifest;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PluginMethod;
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
}
