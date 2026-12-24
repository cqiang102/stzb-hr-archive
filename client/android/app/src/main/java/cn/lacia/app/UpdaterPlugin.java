package cn.lacia.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 应用内更新：从 GitHub Releases 下载 APK，校验后拉起系统安装器。
 *
 * JS 端（app.js）经 window.Capacitor.nativePromise('Updater', ...) 调用：
 *   install({ url })   下载并拉起安装器（url 只接受本仓库 release 的 https 地址）
 *   progress()         轮询进度：{ state: idle|downloading|done|error, percent, received, total }
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private static final String APK_NAME = "stzb-update.apk";
    private static final int MAX_REDIRECTS = 5;
    private static final String[] ALLOWED_PREFIXES = {
        "https://github.com/cqiang102/stzb-hr-archive/",
        "https://objects.githubusercontent.com/",
        "https://release-assets.githubusercontent.com/",
    };

    private volatile String state = "idle";
    private volatile int percent = 0;
    private volatile long received = 0;
    private volatile long total = 0;
    private volatile String lastError = null;

    @PluginMethod
    public void install(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || !isAllowedUrl(url)) {
            call.reject("不支持的更新地址");
            return;
        }
        // Android 8+ 需要「安装未知应用」权限，没有就先跳到系统授权页
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception e) {
                /* 打不开设置页就让用户自己去开 */
            }
            call.reject("请先允许本应用「安装未知应用」，返回后再点一次下载", "NEED_PERMISSION");
            return;
        }
        new Thread(() -> {
            File out = new File(getContext().getCacheDir(), "updates/" + APK_NAME);
            try {
                File dir = out.getParentFile();
                if (dir != null && !dir.exists()) dir.mkdirs();
                if (out.exists()) //noinspection ResultOfMethodCallIgnored
                    out.delete();

                state = "downloading";
                percent = 0;
                received = 0;
                total = 0;
                lastError = null;

                download(url, out);

                // 校验下载到的确实是本应用的安装包，避免装错东西
                PackageManager pm = getContext().getPackageManager();
                PackageInfo info = pm.getPackageArchiveInfo(out.getAbsolutePath(), 0);
                if (info == null || !getContext().getPackageName().equals(info.packageName)) {
                    throw new IllegalStateException("安装包校验失败（不是本应用的安装包）");
                }
                state = "done";
                launchInstaller(out);

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("size", out.length());
                ret.put("versionCode", Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode);
                call.resolve(ret);
            } catch (Exception e) {
                state = "error";
                lastError = e.getMessage() == null ? e.toString() : e.getMessage();
                call.reject(lastError, "DOWNLOAD_FAILED");
            }
        }, "stzb-updater").start();
    }

    @PluginMethod
    public void progress(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("state", state);
        ret.put("percent", percent);
        ret.put("received", received);
        ret.put("total", total);
        if (lastError != null) ret.put("error", lastError);
        call.resolve(ret);
    }

    private boolean isAllowedUrl(String url) {
        for (String p : ALLOWED_PREFIXES) {
            if (url.startsWith(p)) return true;
        }
        return false;
    }

    /** 跟随重定向下载（GitHub release 资产会 302 到 objects.githubusercontent.com） */
    private void download(String urlStr, File out) throws Exception {
        URL url = new URL(urlStr);
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (!"https".equals(url.getProtocol())) throw new IllegalStateException("下载地址必须是 https");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "stzb-hr-archive-updater");
            conn.setRequestProperty("Accept", "application/vnd.github+json, application/octet-stream, */*");
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null) throw new IllegalStateException("下载跳转失败");
                url = new URL(url, loc);
                continue;
            }
            if (code != 200) {
                conn.disconnect();
                throw new IllegalStateException("下载失败（HTTP " + code + "）");
            }
            long contentLength = conn.getContentLengthLong();
            total = contentLength > 0 ? contentLength : 0;
            long sum = 0;
            byte[] buf = new byte[64 * 1024];
            try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(out)) {
                int n;
                while ((n = in.read(buf)) > 0) {
                    fos.write(buf, 0, n);
                    sum += n;
                    received = sum;
                    if (total > 0) percent = (int) Math.min(100, sum * 100 / total);
                }
            } finally {
                conn.disconnect();
            }
            if (sum <= 0) throw new IllegalStateException("下载内容为空");
            if (total > 0 && sum != total) throw new IllegalStateException("下载不完整，请重试");
            return;
        }
        throw new IllegalStateException("重定向次数过多");
    }

    private void launchInstaller(File apk) {
        Context ctx = getContext();
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }
}
