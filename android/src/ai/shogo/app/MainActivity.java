package ai.shogo.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.HashMap;
import java.util.Map;

/**
 * Shogo AI — native shell around the bundled web client.
 *
 * The UI ships inside the APK (assets/) and is served to the WebView through a
 * request interceptor on the virtual origin https://app.local. Serving from an
 * https origin (rather than file://) is what lets the page use fetch with
 * streamed responses and ordinary CORS rules against the AI backend.
 */
public class MainActivity extends Activity {

    private static final String VIRTUAL_HOST = "app.local";
    private static final String START_PATH = "/index.html";
    private static final int BG = Color.rgb(8, 8, 10);
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;

    /**
     * The page is served from the real backend host (not a virtual one), with the
     * bundled assets injected in place of network responses. That makes /api/*
     * requests same-origin, so a CORS preflight can never fail the chat request —
     * the failure mode that used to surface as a bare "Failed to fetch".
     */
    private String pageHost = VIRTUAL_HOST;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        pageHost = readBackendHost();

        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.setBackgroundColor(BG);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setUserAgentString(settings.getUserAgentString() + " ShogoAI/1.5");

        webView.setWebViewClient(new AssetClient(this));
        webView.setWebChromeClient(new FileChooserClient());

        setContentView(webView);
        webView.loadUrl("https://" + pageHost + START_PATH);
    }

    /** Reads the backend host baked in at build time, falling back to the virtual one. */
    private String readBackendHost() {
        try {
            InputStream in = getAssets().open("backend.txt");
            BufferedReader reader = new BufferedReader(new InputStreamReader(in, "utf-8"));
            String line = reader.readLine();
            reader.close();
            if (line != null) {
                String host = line.trim().replaceFirst("^https?://", "").replaceAll("/.*$", "");
                if (!host.isEmpty()) return host;
            }
        } catch (IOException ignored) {
            // Built without a backend: keep the virtual origin.
        }
        return VIRTUAL_HOST;
    }

    /**
     * Without this, every <input type="file"> in the page is inert: WebView has
     * no file picker of its own, so an attach button does nothing at all.
     */
    private final class FileChooserClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(null);
            }
            fileCallback = callback;

            String[] accept = params.getAcceptTypes();
            String mime = "*/*";
            if (accept != null) {
                for (String type : accept) {
                    if (type != null && !type.trim().isEmpty()) {
                        mime = type;
                        break;
                    }
                }
            }

            Intent content = new Intent(Intent.ACTION_GET_CONTENT);
            content.addCategory(Intent.CATEGORY_OPENABLE);
            content.setType(mime);
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                content.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }

            Intent chooser = Intent.createChooser(content, "Attach a file");
            try {
                startActivityForResult(chooser, FILE_CHOOSER_REQUEST);
                return true;
            } catch (Exception noPicker) {
                fileCallback = null;
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (fileCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }

            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        results[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[] { data.getData() };
                }
            }

            fileCallback.onReceiveValue(results);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** Serves bundled assets and hands any external link to the system browser. */
    private static final class AssetClient extends WebViewClient {
        private final MainActivity activity;

        AssetClient(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri == null) return null;

            String host = uri.getHost();
            String path = uri.getPath();
            if (path == null || path.isEmpty()) path = "/";

            boolean ours = VIRTUAL_HOST.equals(host) || activity.pageHost.equals(host);
            if (!ours) return null;

            // /api/* must reach the real server — serving it from assets would 404,
            // and returning null here keeps the call same-origin.
            if (path.startsWith("/api/")) return null;

            return activity.serveAsset(path);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri != null) {
                String host = uri.getHost();
                boolean ours = VIRTUAL_HOST.equals(host) || activity.pageHost.equals(host);
                if (!ours) {
                    activity.openExternal(uri);
                    return true;
                }
            }
            return false;
        }
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
            // No browser installed — keep the user inside the app.
        }
    }

    /** Maps a virtual URL path onto a file inside assets/. */
    private WebResourceResponse serveAsset(String path) {
        String requested = path == null || path.isEmpty() || "/".equals(path) ? "/index.html" : path;
        String assetPath = requested.startsWith("/") ? requested.substring(1) : requested;

        try {
            InputStream stream = getAssets().open(assetPath);
            String mime = mimeFor(assetPath);
            String encoding = isTextual(mime) ? "utf-8" : null;
            Map<String, String> headers = new HashMap<String, String>();
            headers.put("Cache-Control", "no-cache");
            WebResourceResponse response = new WebResourceResponse(mime, encoding, stream);
            response.setResponseHeaders(headers);
            return response;
        } catch (IOException notFound) {
            Map<String, String> headers = new HashMap<String, String>();
            return new WebResourceResponse(
                    "text/plain",
                    "utf-8",
                    404,
                    "Not Found",
                    headers,
                    new ByteArrayInputStream(("Not bundled: " + assetPath).getBytes()));
        }
    }

    private static boolean isTextual(String mime) {
        return mime.startsWith("text/")
                || mime.contains("javascript")
                || mime.contains("json")
                || mime.contains("xml");
    }

    private static String mimeFor(String assetPath) {
        String p = assetPath.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
