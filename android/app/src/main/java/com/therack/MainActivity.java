package com.therack;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(InAppLinksPlugin.class);
        registerPlugin(AppSignaturePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
