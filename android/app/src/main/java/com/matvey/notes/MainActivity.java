package com.matvey.notes;

import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppIdentityPlugin.class);
        super.onCreate(savedInstanceState);
        applySecure();
    }

    @Override
    public void onResume() {
        super.onResume();
        applySecure();
    }

    private void applySecure() {
        SharedPreferences sp = getSharedPreferences("identity", MODE_PRIVATE);
        if (sp.getBoolean("secure", true)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
}
