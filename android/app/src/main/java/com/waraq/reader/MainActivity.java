package com.waraq.reader;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }

                webView.evaluateJavascript(
                    "(function(){try{return typeof window.__waraqHandleHardwareBack==='function'?window.__waraqHandleHardwareBack():'fallback';}catch(e){return 'fallback';}})()",
                    result -> {
                        String normalized = result == null ? "" : result.replace("\"", "").trim();
                        if ("handled".equals(normalized)) {
                            return;
                        }
                        if ("exit".equals(normalized)) {
                            moveTaskToBack(true);
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }
}

