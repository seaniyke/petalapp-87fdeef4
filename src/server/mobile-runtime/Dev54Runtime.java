package __PACKAGE__;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.webkit.WebView;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.FrameLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeWebViewClient;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;
import java.io.File;
import java.io.FileOutputStream;
import android.util.Base64;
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
    private LinearLayout offlineView;
    private String lastTrustedUrl;
    private String state = "active";
    private String authId;
    private String authScheme;
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback networkCallback;
    private OnBackPressedCallback backCallback;
    private boolean pageLoadFailed;
    private boolean connected() {
        Network network = connectivity == null ? null : connectivity.getActiveNetwork();
        NetworkCapabilities caps = network == null ? null : connectivity.getNetworkCapabilities(network);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }
    private void emit(String name, JSONObject detail) {
        getActivity().runOnUiThread(() -> { if (trusted()) getBridge().getWebView().evaluateJavascript("window.__dev54Event && window.__dev54Event(" + JSONObject.quote(name) + "," + detail + ")", null); });
    }
    private void networkChanged() {
        try { emit("networkChange", new JSONObject().put("connected", connected())); } catch (Exception ignored) {}
        getActivity().runOnUiThread(() -> { if (connected() && offlineView != null && state.equals("active")) retryLoad(); });
    }
    private void retryLoad() { getBridge().getWebView().loadUrl(lastTrustedUrl == null ? config.optString("startURL", origin) : lastTrustedUrl); }
    private void showLoadFailure() {
        if (offlineView != null) return;
        offlineView = new LinearLayout(getContext()); offlineView.setOrientation(LinearLayout.VERTICAL); offlineView.setGravity(android.view.Gravity.CENTER);
        android.util.TypedValue background = new android.util.TypedValue(); getContext().getTheme().resolveAttribute(android.R.attr.colorBackground, background, true); offlineView.setBackgroundColor(background.data);
        ImageView icon = new ImageView(getContext()); icon.setImageDrawable(getContext().getApplicationInfo().loadIcon(getContext().getPackageManager()));
        int size = (int)(64 * getContext().getResources().getDisplayMetrics().density); offlineView.addView(icon, new LinearLayout.LayoutParams(size, size));
        TextView name = new TextView(getContext()); name.setText(config.optString("appName")); name.setTextSize(20); offlineView.addView(name);
        TextView text = new TextView(getContext()); text.setText(connected() ? "Couldn’t load this page" : "You’re offline"); text.setTextSize(18); offlineView.addView(text);
        Button retry = new Button(getContext()); retry.setText("Retry"); retry.setOnClickListener(v -> retryLoad()); offlineView.addView(retry);
        ((FrameLayout)getActivity().findViewById(android.R.id.content)).addView(offlineView, new FrameLayout.LayoutParams(-1, -1));
    }
    private boolean allowed(Uri url) {
        if (origin.equals(originOf(url))) return true;
        org.json.JSONArray hosts = config.optJSONArray("allowedHosts");
        if (hosts != null) for (int i = 0; i < hosts.length(); i++) { String h = hosts.optString(i); String host = url.getHost(); if (host != null && (h.equals(host) || (h.startsWith("*.") && host.endsWith(h.substring(1))))) return true; }
        return false;
    }
    @Override public Boolean shouldOverrideLoad(Uri url) {
        if ("https".equals(url.getScheme()) && url.getUserInfo() == null && !allowed(url)) {
            try { new CustomTabsIntent.Builder().build().launchUrl(getActivity(), url); } catch (Exception ignored) {}
            return true;
        }
        return null;
    }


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
            lastTrustedUrl = config.optString("startURL", origin);
            connectivity = (ConnectivityManager)getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network network) { networkChanged(); }
                @Override public void onLost(Network network) { networkChanged(); }
                @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) { networkChanged(); }
            };
            connectivity.registerDefaultNetworkCallback(networkCallback);
            // Extend, rather than discard, Capacitor’s navigation/error/reset handling.
            getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    super.onReceivedError(view, request, error);
                    if (request.isForMainFrame()) { pageLoadFailed = true; showLoadFailure(); }
                }
                @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { pageLoadFailed = false; super.onPageStarted(view, url, favicon); }
                @Override public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    if (!pageLoadFailed && trusted()) { lastTrustedUrl = url; if (offlineView != null) { ((FrameLayout)getActivity().findViewById(android.R.id.content)).removeView(offlineView); offlineView = null; } }
                }
            });
            getBridge().getWebView().setDownloadListener((url, userAgent, disposition, mime, length) -> {
                if (!trusted()) return;
                // Fetch inside the app origin: browser cookie/CORS rules stay intact, including redirects.
                String filename = android.webkit.URLUtil.guessFileName(url, disposition, mime);
                getBridge().getWebView().evaluateJavascript("window.dev54 && window.dev54.download({url:" + JSONObject.quote(url) + ",filename:" + JSONObject.quote(filename) + "}).catch(function(e){window.__dev54Event('downloadError',{code:e.code||'download_failed'})})", null);
            });
            backCallback = new OnBackPressedCallback(true) {
                @Override public void handleOnBackPressed() {
                    if (getBridge().getWebView().canGoBack()) getBridge().getWebView().goBack();
                    else { setEnabled(false); getActivity().getOnBackPressedDispatcher().onBackPressed(); setEnabled(true); }
                }
            };
            getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), backCallback);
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
            if (action.equals("networkStatus")) { reply(id, new JSONObject().put("connected", connected()), null); return; }
            if (action.equals("appState")) { reply(id, new JSONObject().put("state", state), null); return; }
            if (action.equals("browserOpen") || action.equals("browserAuth")) {
                Uri url = Uri.parse(options.getString("url"));
                if (!"https".equals(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null) { reply(id, null, "invalid_url"); return; }
                if (action.equals("browserAuth")) {
                    if (authId != null) { reply(id, null, "authentication_busy"); return; }
                    String scheme = options.optString("callbackScheme");
                    org.json.JSONArray schemes = config.optJSONArray("linkSchemes"); boolean valid = false;
                    if (schemes != null) for (int i = 0; i < schemes.length(); i++) if (scheme.equals(schemes.optString(i))) valid = true;
                    if (!valid) { reply(id, null, "invalid_callback_scheme"); return; }
                    authId = id; authScheme = scheme;
                    new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> { if (id.equals(authId)) { authId = null; authScheme = null; reply(id, null, "authentication_timeout"); } }, 115000);
                }
                new CustomTabsIntent.Builder().build().launchUrl(getActivity(), url);
                if (action.equals("browserOpen")) reply(id, new JSONObject().put("opened", true), null);
                return;
            }
            if (action.equals("saveFile")) {
                String encoded = options.getString("data"), name = options.optString("filename");
                if (encoded.length() > 27962028 || !name.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}")) { reply(id, null, "invalid_file"); return; }
                byte[] data = Base64.decode(encoded, Base64.DEFAULT);
                if (data.length > 20 * 1024 * 1024) { reply(id, null, "file_too_large"); return; }
                File dir = new File(getContext().getCacheDir(), "dev54-exports"); dir.mkdirs();
                File[] old = dir.listFiles(); if (old != null) for (File folder : old) if (System.currentTimeMillis() - folder.lastModified() > 86400000) { File[] files = folder.listFiles(); if (files != null) for (File stale : files) stale.delete(); folder.delete(); }
                File folder = new File(dir, java.util.UUID.randomUUID().toString()); folder.mkdirs(); File file = new File(folder, name);
                try (FileOutputStream output = new FileOutputStream(file)) { output.write(data); }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".dev54.files", file);
                String mime = options.optString("mimeType", "application/octet-stream").split(";")[0];
                if (!mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) mime = "application/octet-stream";
                Intent share = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(Intent.createChooser(share, "Save or share")); reply(id, new JSONObject().put("opened", true).put("filename", name), null); return;
            }
            if (action.equals("review")) {
                ReviewManager manager = ReviewManagerFactory.create(getContext());
                manager.requestReviewFlow().addOnCompleteListener(task -> {
                    if (!task.isSuccessful()) { reply(id, null, "review_unavailable"); return; }
                    manager.launchReviewFlow(getActivity(), task.getResult()).addOnCompleteListener(done -> reply(id, "{\"requested\":true}", done.isSuccessful() ? null : "review_unavailable"));
                }); return;
            }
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
        } catch (Exception ignored) { authenticating = false; if (action.equals("browserAuth")) { authId = null; authScheme = null; } reply(id, null, "native_operation_failed"); }
    }
    @Override protected void handleOnNewIntent(Intent intent) {
        Uri url = intent.getData();
        if (authId != null && url != null && authScheme.equals(url.getScheme())) {
            String id = authId; authId = null; authScheme = null;
            try { reply(id, new JSONObject().put("url", url.toString()), null); } catch (Exception ignored) { reply(id, null, "authentication_failed"); }
        }
    }
    @Override protected void handleOnResume() { state = "active"; try { emit("appState", new JSONObject().put("state", state)); } catch (Exception ignored) {} }
    @Override protected void handleOnPause() { state = "inactive"; try { emit("appState", new JSONObject().put("state", state)); } catch (Exception ignored) {} }
    @Override protected void handleOnStop() { state = "background"; try { emit("appState", new JSONObject().put("state", state)); } catch (Exception ignored) {} if (prompt != null && authenticating) prompt.cancelAuthentication(); }
    @Override protected void handleOnDestroy() { if (connectivity != null && networkCallback != null) connectivity.unregisterNetworkCallback(networkCallback); if (backCallback != null) backCallback.remove(); }

}
