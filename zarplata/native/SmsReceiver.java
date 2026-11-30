package com.matvey.zp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import org.json.JSONArray;
import org.json.JSONObject;

public class SmsReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        try {
            SmsMessage[] ms = Telephony.Sms.Intents.getMessagesFromIntent(intent);
            if (ms == null || ms.length == 0) return;
            String from = ms[0].getOriginatingAddress();
            if (from == null || !from.endsWith("900")) return;
            StringBuilder sb = new StringBuilder();
            for (SmsMessage m : ms) sb.append(m.getMessageBody());
            synchronized (SmsReceiver.class) {
                SharedPreferences p = ctx.getSharedPreferences("zp", 0);
                JSONArray a = new JSONArray(p.getString("q", "[]"));
                JSONObject o = new JSONObject();
                o.put("t", sb.toString());
                o.put("ts", System.currentTimeMillis());
                o.put("s", "sms");
                a.put(o);
                p.edit().putString("q", a.toString()).apply();
            }
        } catch (Exception e) {
        }
    }
}
