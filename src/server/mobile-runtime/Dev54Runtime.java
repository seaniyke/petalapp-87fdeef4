package __PACKAGE__;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;

/** Exact-origin, top-frame channel; no unrestricted JavascriptInterface. */
@CapacitorPlugin(name = "Dev54Runtime")
public class Dev54Runtime extends Plugin {
    private JSONObject config;
    private String origin;
    private boolean authenticating;
    private BiometricPrompt prompt;
    private String lastInsets = "";

    private String asset(String name) throws Exception {
        try (InputStream input = getContext().getAssets().open(name); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private boolean trusted() {
        try { return origin.equals(originOf(Uri.parse(getBridge().getWebView().getUrl()))); }
        catch (Exception ignored) { return false; }
    }
    private String originOf(Uri u) {
        if (!"https".equals(u.getScheme()) || u.getHost() == null || u.getUserInfo() != null) return "";
        return "https://" + u.getHost().toLowerCase(java.util.Locale.ROOT) + (u.getPort() == -1 || u.getPort() == 443 ? "" : ":" + u.getPort());
    }
    private JSONObject insets() {
        JSONObject result = new JSONObject();
        WindowInsetsCompat w = ViewCompat.getRootWindowInsets(getActivity().getWindow().getDecorView());
        Insets safe = w == null ? Insets.NONE : w.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
        Insets ime = w == null ? Insets.NONE : w.getInsets(WindowInsetsCompat.Type.ime());
        float density = getContext().getResources().getDisplayMetrics().density;
        try {
            result.put("top", safe.top / density); result.put("bottom", safe.bottom / density);
            result.put("left", safe.left / density); result.put("right", safe.right / density);
            result.put("keyboard", ime.bottom / density);
        } catch (Exception ignored) {}
        return result;
    }
    private void updateInsets() {
        String value = insets().toString();
        if (!value.equals(lastInsets) && trusted()) {
            lastInsets = value;
            getBridge().getWebView().evaluateJavascript("window.__dev54Insets && window.__dev54Insets(" + value + ")", null);
        }
    }
    @Override public void load() {
        try {
            config = new JSONObject(asset("dev54-config.json"));
            origin = config.getString("origin");
            String source = asset("dev54-bridge.js");
            config.put("platform", "android"); config.put("insets", insets());
            int launchColor = Color.parseColor(config.optString("backgroundColor", "#FFFFFF"));
            String initialStyle = config.optString("statusBarTheme", "auto");
            boolean darkIcons = initialStyle.equals("dark") || (initialStyle.equals("auto") && Color.red(launchColor) * 0.299 + Color.green(launchColor) * 0.587 + Color.blue(launchColor) * 0.114 >= 150);
            new WindowInsetsControllerCompat(getActivity().getWindow(), getBridge().getWebView()).setAppearanceLightStatusBars(darkIcons);
            getActivity().getWindow().getDecorView().setBackgroundColor(launchColor);
            String script = "window.__DEV54_NATIVE_CONFIG__=" + config + ";\n" + source;
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                throw new IllegalStateException("Dev54 requires an updated Android System WebView");
            }
            WebViewCompat.addWebMessageListener(getBridge().getWebView(), "Dev54Channel", Collections.singleton(origin),
                (view, message, sourceOrigin, mainFrame, replyProxy) -> {
                    if (!mainFrame || !origin.equals(originOf(sourceOrigin)) || !trusted()) return;
                    try { dispatch(new JSONObject(message.getData())); } catch (Exception ignored) {}
                });
            WebViewCompat.addDocumentStartJavaScript(getBridge().getWebView(), script, Collections.singleton(origin));
            // Global layout observes rotation/IME without replacing Capacitor's insets listener.
            getBridge().getWebView().getViewTreeObserver().addOnGlobalLayoutListener(this::updateInsets);
        } catch (Exception error) { throw new IllegalStateException("Dev54 native runtime initialization failed", error); }
    }
    private void reply(String id, Object result, String error) {
        getActivity().runOnUiThread(() -> {
            if (!trusted()) return;
            String failure = error == null ? "null" : "{\"code\":" + JSONObject.quote(error) + ",\"message\":\"Native operation could not complete\"}";
            getBridge().getWebView().evaluateJavascript("window.__dev54Reply && window.__dev54Reply(" + JSONObject.quote(id) + "," + (result == null ? "null" : result.toString()) + "," + failure + ")", null);
        });
    }
    private boolean enabled(String feature) {
        return config.optJSONArray("features") != null && config.optJSONArray("features").toString().contains("\"" + feature + "\"");
    }
    private void dispatch(JSONObject request) throws Exception {
        String id = request.getString("id"), action = request.getString("action");
        if (id.length() > 150) return;
        JSONObject options = request.optJSONObject("options");
        if (options == null) options = new JSONObject();
        String feature = action.equals("share") ? "sharing" : (action.equals("authenticate") || action.equals("biometricsAvailable") ? "biometrics" : (action.equals("impact") || action.equals("notification") || action.equals("selection") ? "haptics" : ""));
        if (!feature.isEmpty() && !enabled(feature)) { reply(id, null, "feature_disabled"); return; }
        try {
            if (action.equals("insets")) { reply(id, insets(), null); return; }
            if (action.equals("statusBar")) {
                String style = options.getString("style");
                if (!style.equals("light") && !style.equals("dark")) throw new Exception();
                new WindowInsetsControllerCompat(getActivity().getWindow(), getBridge().getWebView()).setAppearanceLightStatusBars(style.equals("dark"));
                String color = options.optString("backgroundColor");
                if (color.matches("#[0-9a-fA-F]{6}")) {
                    getActivity().getWindow().setStatusBarColor(Color.parseColor(color));
                    getActivity().getWindow().getDecorView().setBackgroundColor(Color.parseColor(color));
                }
            } else if (action.equals("clipboardRead") || action.equals("clipboardWrite")) {
                ClipboardManager cb = (ClipboardManager)getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                if (action.equals("clipboardWrite")) cb.setPrimaryClip(ClipData.newPlainText("", options.optString("text")));
                else { reply(id, new JSONObject().put("text", cb.hasPrimaryClip() && cb.getPrimaryClip() != null ? cb.getPrimaryClip().getItemAt(0).coerceToText(getContext()).toString() : ""), null); return; }
            } else if (action.equals("share")) {
                String url = options.optString("url");
                if (!url.isEmpty() && !url.matches("https?://.*")) throw new Exception();
                Intent intent = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, options.optString("text") + (url.isEmpty() ? "" : "\n" + url)).putExtra(Intent.EXTRA_SUBJECT, options.optString("title"));
                getActivity().startActivity(Intent.createChooser(intent, null));
                reply(id, new JSONObject().put("success", true), null); return;
            } else if (action.equals("biometricsAvailable")) {
                reply(id, new JSONObject().put("available", BiometricManager.from(getContext()).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS), null); return;
            } else if (action.equals("authenticate")) {
                if (authenticating) { reply(id, null, "biometrics_busy"); return; }
                authenticating = true;
                prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { authenticating = false; reply(id, "{\"success\":true}", null); }
                    @Override public void onAuthenticationError(int code, CharSequence text) { authenticating = false; reply(id, "{\"success\":false,\"error\":\"biometrics_canceled_or_unavailable\"}", null); }
                });
                prompt.authenticate(new BiometricPrompt.PromptInfo.Builder().setTitle(options.optString("reason", "Authenticate")).setNegativeButtonText("Cancel").setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG).build());
                return;
            } else if (action.equals("impact") || action.equals("notification") || action.equals("selection")) {
                Vibrator vibrator = (Vibrator)getContext().getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    String style = options.optString("style");
                    long duration = action.equals("selection") ? 10 : (style.equals("heavy") ? 40 : (style.equals("soft") ? 30 : 20));
                    int amplitude = style.equals("light") ? 32 : (style.equals("heavy") ? 192 : (style.equals("soft") ? 48 : (style.equals("rigid") ? 150 : 96)));
                    if (action.equals("notification")) {
                        long[] pattern = options.optString("type").equals("error") ? new long[]{0, 40, 70, 40, 70, 40} : (options.optString("type").equals("warning") ? new long[]{0, 60} : new long[]{0, 20, 70, 20});
                        if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1)); else vibrator.vibrate(pattern, -1);
                    } else if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createOneShot(duration, amplitude)); else vibrator.vibrate(duration);
                }
            } else { reply(id, null, "unsupported_action"); return; }
            reply(id, "{}", null);
        } catch (Exception ignored) { authenticating = false; reply(id, null, "native_operation_failed"); }
    }
    @Override protected void handleOnStop() { if (prompt != null && authenticating) prompt.cancelAuthentication(); }
}
