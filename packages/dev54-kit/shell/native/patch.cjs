const fs=require('fs'),path=require('path');
const cfg=JSON.parse(fs.readFileSync('dev54.generated.json','utf8'));
const javaOrigins=cfg.microphoneOrigins.map(x=>'\"'+x+'\"').join(',');
if((process.env.CAPACITOR_PLATFORM_NAME||'android')!=='android'||!fs.existsSync('android')) process.exit(0);
const assets='android/app/src/main/assets'; fs.mkdirSync(assets,{recursive:true});
fs.copyFileSync('native/dev54-native.js',path.join(assets,'dev54-native.js'));
function find(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);if(fs.statSync(p).isDirectory()){const r=find(p);if(r)return r}else if(f==='MainActivity.java')return p}}
const ma=find('android/app/src/main/java');
if (!ma) throw new Error('Android activity is missing');
fs.writeFileSync(ma,`package ${cfg.appId};

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeWebChromeClient;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import java.io.InputStream;
import java.util.HashSet;
import java.util.Set;

public class MainActivity extends BridgeActivity {
    private static final int MIC_REQUEST = 4242;
    private PermissionRequest pendingMic;

    // Capture is restricted to exact customer-verified origins.
    static boolean trusted(Uri o) {
        if (o == null || !"https".equals(o.getScheme())) return false;
        String origin = o.toString();
        for (String allowed : new String[] { ${javaOrigins} }) if (allowed.equals(origin) || (allowed + "/").equals(origin)) return true;
        return false;
    }
    private boolean trustedTop() {
        if (bridge == null || bridge.getWebView() == null) return false;
        Uri top = Uri.parse(bridge.getWebView().getUrl() == null ? "" : bridge.getWebView().getUrl());
        return "https".equals(top.getScheme()) && "${new URL(cfg.origin).hostname}".equals(top.getHost()) && top.getPort() == -1;
    }

    private void handleMic(PermissionRequest r) {
        boolean audio = false;
        for (String res : r.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) audio = true;
        if (${!cfg.microphone} || !audio || !trusted(r.getOrigin()) || !trustedTop()) { r.deny(); return; }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            r.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else {
            if (pendingMic != null) pendingMic.deny();
            pendingMic = r;
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.RECORD_AUDIO }, MIC_REQUEST);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != MIC_REQUEST || pendingMic == null) return;
        PermissionRequest r = pendingMic; pendingMic = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED && trusted(r.getOrigin()) && trustedTop()) r.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        else r.deny();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (${!!cfg.preview}) {
            android.widget.TextView badge = new android.widget.TextView(this);
            badge.setText("Dev54");
            badge.setTextColor(android.graphics.Color.WHITE);
            badge.setBackgroundColor(android.graphics.Color.rgb(23, 23, 23));
            badge.setTextSize(12);
            int dp = Math.max(1, Math.round(getResources().getDisplayMetrics().density));
            badge.setPadding(8 * dp, 3 * dp, 8 * dp, 3 * dp);
            badge.setClickable(false);
            badge.setFocusable(false);
            android.widget.FrameLayout.LayoutParams params = new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                android.view.Gravity.BOTTOM | android.view.Gravity.RIGHT);
            params.setMargins(0, 0, 8 * dp, 8 * dp);
            addContentView(badge, params);
        }
        // Hide wallet balances from the recent-apps preview and screen recordings.
        if (${!!cfg.preventScreenshots}) getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        WebView w = this.bridge != null ? this.bridge.getWebView() : null;
        if (w == null) return;
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // Replace Capacitor's grant-everything handler: audio only, trusted pages only.
        w.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingMic == request) pendingMic = null;
            }
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> handleMic(request));
            }
        });
        w.getSettings().setMediaPlaybackRequiresUserGesture(true);
        try {
            InputStream in = getAssets().open("dev54-native.js");
            byte[] buf = new byte[in.available()];
            int n = in.read(buf); in.close();
            String js = new String(buf, 0, n, "UTF-8");
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                Set<String> origins = new HashSet<>();
                origins.add("${cfg.origin}");
                WebViewCompat.addDocumentStartJavaScript(w, js, origins);
            }
        } catch (Exception ignored) {}
    }
}
`);
const man='android/app/src/main/AndroidManifest.xml';let m=fs.readFileSync(man,'utf8');
for(const p of ['android.permission.USE_BIOMETRIC','android.permission.VIBRATE','android.permission.ACCESS_NETWORK_STATE',...(cfg.microphone ? ['android.permission.RECORD_AUDIO','android.permission.MODIFY_AUDIO_SETTINGS'] : [])]) if(!m.includes(p)) m=m.replace('</manifest>',`    <uses-permission android:name="${p}" />\n</manifest>`);
fs.writeFileSync(man,m);
const g='android/app/build.gradle';let gs=fs.readFileSync(g,'utf8');if(!gs.includes('androidx.webkit:webkit'))fs.appendFileSync(g,'\ndependencies { implementation "androidx.webkit:webkit:1.12.1" }\n');console.log('Dev54 native features patched',ma);
