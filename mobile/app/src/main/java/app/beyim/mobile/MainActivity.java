package app.beyim.mobile;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.widget.Toolbar;

/**
 * BEY!M Android app: a hardened native WebView shell around the BEY!M web app.
 *
 * - The server address is stored in SharedPreferences and can be changed at any
 *   time from the app menu (⋮ → Server address), so the APK survives server
 *   migrations without a rebuild.
 * - Photo uploads (camera capture / file picker) work through onShowFileChooser.
 * - Workbook downloads are routed to the system DownloadManager with session
 *   cookies attached.
 */
public class MainActivity extends Activity {

    private static final String PREFS = "beyim_prefs";
    private static final String KEY_URL = "server_url";
    /** Default BEY!M server. Change it in the app menu after a server migration. */
    private static final String DEFAULT_URL = "https://3000-i9kligevanewgxpzkbd8t.e2b.app";
    private static final int FILE_CHOOSER_CODE = 101;

    private WebView web;
    private ValueCallback<Uri[]> fileUploadCallback;
    private String homeUrl;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        homeUrl = prefs.getString(KEY_URL, DEFAULT_URL);

        FrameLayout root = new FrameLayout(this);

        // --- top bar ---
        Toolbar toolbar = new Toolbar(this);
        toolbar.setTitle("BEY!M");
        toolbar.setSubtitle(Uri.parse(homeUrl).getHost());
        toolbar.setBackgroundColor(0xFF0B1B33);
        toolbar.setTitleTextColor(0xFFFFFFFF);
        toolbar.setSubtitleTextColor(0xFFA3B7D4);
        toolbar.inflateMenu(R.menu.main_menu);
        toolbar.setOnMenuItemClickListener(this::onMenuItemClicked);

        // --- web view ---
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                if (scheme.equals("http") || scheme.equals("https")) {
                    // keep the app inside the configured server; open anything else externally
                    String appHost = Uri.parse(homeUrl).getHost();
                    return !uri.getHost().equals(appHost);
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) { }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                }
                fileUploadCallback = callback;
                Intent chooser = Intent.createChooser(params.createIntent(), "Select source");
                // make "take a photo" reachable even when the site's camera hint is hidden
                Intent camera = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                try {
                    startActivityForResult(chooser, FILE_CHOOSER_CODE);
                } catch (Exception e) {
                    fileUploadCallback = null;
                    Toast.makeText(MainActivity.this, "No file/camera app available", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });

        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) req.addRequestHeader("Cookie", cookies);
                if (userAgent != null) req.addRequestHeader("User-Agent", userAgent);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                if (mimeType != null) req.setMimeType(mimeType);
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                dm.enqueue(req);
                Toast.makeText(this, "Downloading " + name, Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) { }
            }
        });

        root.addView(toolbar, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));
        FrameLayout.LayoutParams webParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        webParams.topMargin = dp(56);
        root.addView(web, webParams);
        setContentView(root);

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            loadHome();
        }

        // First run with a placeholder server: ask immediately.
        if (getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_URL, DEFAULT_URL).isEmpty()) {
            promptForServer();
        }
    }

    private void loadHome() {
        web.loadUrl(homeUrl);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_CODE && fileUploadCallback != null) {
            fileUploadCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileUploadCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    private boolean onMenuItemClicked(MenuItem item) {
        int id = item.getItemId();
        if (id == R.id.action_server) {
            promptForServer();
            return true;
        } else if (id == R.id.action_reload) {
            web.reload();
            return true;
        } else if (id == R.id.action_browser) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(homeUrl)));
            } catch (Exception ignored) { }
            return true;
        }
        return false;
    }

    /** Dialog to change the BEY!M server address (persisted across launches). */
    private void promptForServer() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setSingleLine(true);
        input.setText(homeUrl);
        input.setHint("https://your-beyim-server.example.com");
        input.setSelectAllOnFocus(true);

        FrameLayout container = new FrameLayout(this);
        container.setPadding(dp(24), dp(8), dp(24), 0);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        container.addView(input, lp);

        new AlertDialog.Builder(this)
                .setTitle("BEY!M server address")
                .setMessage("Enter the full URL of your BEY!M server (including https://). "
                        + "The app loads this site and keeps you signed in there.")
                .setView(container)
                .setPositiveButton("Connect", (dialog, which) -> {
                    String value = input.getText().toString().trim();
                    if (!value.startsWith("http://") && !value.startsWith("https://")) {
                        value = "https://" + value;
                    }
                    homeUrl = value;
                    getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_URL, value).apply();
                    loadHome();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }
}
