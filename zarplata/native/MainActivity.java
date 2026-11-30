package com.matvey.zp;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmsQueuePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
