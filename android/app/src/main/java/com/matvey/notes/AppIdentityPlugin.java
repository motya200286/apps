package com.matvey.notes;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppIdentity")
public class AppIdentityPlugin extends Plugin {
    static final String[] ALIASES = {"default", "calc", "notes", "clock", "weather", "files"};

    private String cls(String id) {
        return "com.matvey.notes.Alias_" + id;
    }

    @PluginMethod
    public void getCurrent(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        String cur = "default";
        for (String a : ALIASES) {
            ComponentName cn = new ComponentName(getContext().getPackageName(), cls(a));
            if (pm.getComponentEnabledSetting(cn) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) cur = a;
        }
        JSObject o = new JSObject();
        o.put("id", cur);
        call.resolve(o);
    }

    @PluginMethod
    public void setIdentity(PluginCall call) {
        String id = call.getString("id", "default");
        boolean found = false;
        for (String a : ALIASES) if (a.equals(id)) found = true;
        if (!found) { call.reject("unknown"); return; }
        PackageManager pm = getContext().getPackageManager();
        // сначала включаем новый, затем отключаем остальные, чтобы лаунчер не остался без ярлыка
        pm.setComponentEnabledSetting(new ComponentName(getContext().getPackageName(), cls(id)),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        for (String a : ALIASES) {
            if (a.equals(id)) continue;
            pm.setComponentEnabledSetting(new ComponentName(getContext().getPackageName(), cls(a)),
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        }
        call.resolve();
    }

    @PluginMethod
    public void pinShortcut(PluginCall call) {
        String label = call.getString("label", "");
        if (label.isEmpty() || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) { call.reject("unsupported"); return; }
        ShortcutManager sm = getContext().getSystemService(ShortcutManager.class);
        if (sm == null || !sm.isRequestPinShortcutSupported()) { call.reject("unsupported"); return; }
        Intent i = new Intent(getContext(), MainActivity.class);
        i.setAction(Intent.ACTION_MAIN);
        int res = getContext().getResources().getIdentifier("ic_alias_" + call.getString("icon", "calc"), "mipmap", getContext().getPackageName());
        if (res == 0) res = getContext().getResources().getIdentifier("ic_launcher", "mipmap", getContext().getPackageName());
        ShortcutInfo info = new ShortcutInfo.Builder(getContext(), "custom_" + System.currentTimeMillis())
                .setShortLabel(label).setLongLabel(label)
                .setIcon(Icon.createWithResource(getContext(), res)).setIntent(i).build();
        sm.requestPinShortcut(info, null);
        call.resolve();
    }

    @PluginMethod
    public void setSecure(PluginCall call) {
        final boolean on = call.getBoolean("on", true);
        getContext().getSharedPreferences("identity", android.content.Context.MODE_PRIVATE).edit().putBoolean("secure", on).apply();
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        });
        call.resolve();
    }
}
