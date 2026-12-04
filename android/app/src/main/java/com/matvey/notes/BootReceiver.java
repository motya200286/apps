package com.matvey.notes;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import androidx.core.content.ContextCompat;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        try {
            if (ctx.getSharedPreferences(VkService.PREFS, Context.MODE_PRIVATE).getBoolean("run", false)) {
                ContextCompat.startForegroundService(ctx, new Intent(ctx, VkService.class));
            }
        } catch (Exception ignored) { }
    }
}
