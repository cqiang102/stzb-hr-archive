package cn.lacia.app;

import android.os.Bundle;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

/**
 * 系统返回键 / 返回手势：WebView 有历史就返回上一页（hash 路由：档案 → 名册 → 赛季 …），
 * 没有历史才交给系统退出。用 OnBackPressedDispatcher 注册，Android 13+ 预测性返回手势也能接管。
 * 同时注册应用内更新插件 UpdaterPlugin（GitHub Releases 下载 APK 并拉起系统安装器）。
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null && bridge.getWebView().canGoBack()) {
                    bridge.getWebView().goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }
}
