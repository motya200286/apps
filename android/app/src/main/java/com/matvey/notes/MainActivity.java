package com.matvey.notes;

import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        enablePrivacy();
    }

    @Override
    public void onResume() {
        super.onResume();
        enablePrivacy();
    }

    private void enablePrivacy() {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
}
