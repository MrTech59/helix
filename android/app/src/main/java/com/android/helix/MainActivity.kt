package com.android.helix

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    companion object {
        private const val TAG = "HelixAndroid"
    }

    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var notifications: HelixNotifications

    private var pendingFileChooser: ValueCallback<Array<Uri>>? = null
    private var pendingPairingTarget: PairingTarget? = null
    private var pendingNotificationId: String? = null
    private var pendingOpenSessionId: String? = null
    private var pendingOpenBackendId: String? = null
    private var bridgeScript: String? = null
    private var backInFlight = false

    private val qrScannerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result: ActivityResult ->
        if (result.resultCode == RESULT_OK) {
            handleScannedQr(result.data?.getStringExtra(QrScannerActivity.EXTRA_RESULT_RAW))
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result: ActivityResult ->
        deliverFileChooserResult(result.resultCode, result.data)
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        dispatchNotificationPermission(if (granted) "granted" else "denied")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val savedTheme = HelixThemePreferences.load(applicationContext)
        if (savedTheme != null && !savedTheme.dark) {
            setTheme(R.style.Theme_Helix_Light)
        }
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        window.isNavigationBarContrastEnforced = false
        savedTheme?.let { window.setBackgroundDrawable(ColorDrawable(it.color)) }
        setContentView(R.layout.activity_main)
        root = findViewById(R.id.root)
        notifications = HelixNotifications(applicationContext)
        applyWindowInsets()
        createWebView()
        savedTheme?.let { applyThemeChrome(it.dark, it.color) }
        webView.addJavascriptInterface(HelixBridge(this, notifications), "HelixAndroid")
        setupBackHandling()
        loadInitialContent(intent, savedInstanceState == null)
    }

    override fun onStart() {
        super.onStart()
        HelixEventService.appForeground = true
        notifications.cancelSessionNotifications()
        HelixEventService.startIfConfigured(this)
    }

    override fun onStop() {
        HelixEventService.appForeground = false
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val target = intent.data?.toString()?.let { PairingUri.parseUri(it) }
        if (target != null) {
            if (target.serverUrl != null) {
                pendingPairingTarget = null
                webView.loadUrl(PairingUri.buildAppUrl(target))
            } else {
                dispatchPairing(target)
            }
            return
        }
        val openSessionId = intent.getStringExtra(HelixNotifications.EXTRA_SESSION_ID)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
        if (openSessionId != null) {
            val backendId = intent.getStringExtra(HelixNotifications.EXTRA_BACKEND_ID)
                ?.trim()
                .orEmpty()
            val currentUrl = webView.url
            if (currentUrl != null && HelixAssets.isAppAssetUrl(currentUrl)) {
                dispatchOpenSession(openSessionId, backendId)
            } else {
                pendingOpenSessionId = openSessionId
                pendingOpenBackendId = backendId
            }
            return
        }
        intent.getStringExtra(HelixNotifications.EXTRA_NOTIFICATION_ID)?.let { id ->
            val currentUrl = webView.url
            if (currentUrl != null && HelixAssets.isAppAssetUrl(currentUrl)) {
                dispatchNotificationClick(id)
            } else {
                pendingNotificationId = id
            }
        }
    }

    private fun applyWindowInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(
                bars.left,
                bars.top,
                bars.right,
                maxOf(bars.bottom, ime.bottom),
            )
            WindowInsetsCompat.CONSUMED
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView() {
        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(HelixAssets.HOST)
            .addPathHandler("/", HelixAssetHandler(assets))
            .build()

        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(ContextCompat.getColor(this@MainActivity, R.color.helix_background))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                loadsImagesAutomatically = true
                useWideViewPort = true
                loadWithOverviewMode = false
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                allowFileAccess = false
                allowContentAccess = false
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false)
                cacheMode = WebSettings.LOAD_DEFAULT
                userAgentString = "$userAgentString HelixAndroid/${BuildConfig.VERSION_NAME}"
                safeBrowsingEnabled = true
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
                WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false)
            }
            webViewClient = HelixWebViewClient(assetLoader)
            webChromeClient = HelixChromeClient()
            setDownloadListener { url, _, _, _, _ ->
                if (url.startsWith("http://", ignoreCase = true) ||
                    url.startsWith("https://", ignoreCase = true)
                ) {
                    openExternalUrl(url)
                }
            }
        }
        root.addView(webView)
    }

    private fun setupBackHandling() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (backInFlight) return
                    backInFlight = true
                    webView.evaluateJavascript(
                        "(function(){try{return !!(window.__helixHandleBack&&window.__helixHandleBack());}catch(e){return false;}})()",
                    ) { raw ->
                        backInFlight = false
                        val handled = raw == "true"
                        if (handled) return@evaluateJavascript
                        if (webView.canGoBack()) {
                            webView.goBack()
                        } else {
                            finish()
                        }
                    }
                }
            },
        )
    }

    private fun loadInitialContent(intent: Intent?, firstLaunch: Boolean) {
        val target = if (firstLaunch) {
            intent?.data?.toString()?.let { PairingUri.parseUri(it) }
        } else {
            null
        }
        if (target != null && target.serverUrl != null) {
            webView.loadUrl(PairingUri.buildAppUrl(target))
            return
        }
        if (target != null) {
            pendingPairingTarget = target
        }
        intent?.getStringExtra(HelixNotifications.EXTRA_NOTIFICATION_ID)?.let { id ->
            pendingNotificationId = id
        }
        intent?.getStringExtra(HelixNotifications.EXTRA_SESSION_ID)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?.let { sessionId ->
                pendingOpenSessionId = sessionId
                pendingOpenBackendId = intent.getStringExtra(HelixNotifications.EXTRA_BACKEND_ID)
                    ?.trim()
                    .orEmpty()
            }
        webView.loadUrl(HelixAssets.BASE_URL)
    }

    private fun injectBridgeScript() {
        val script = bridgeScript ?: assets.open("helix-android.js")
            .bufferedReader(Charsets.UTF_8)
            .use { it.readText() }
            .also { bridgeScript = it }
        webView.evaluateJavascript(script, null)
    }

    private inner class HelixWebViewClient(
        private val assetLoader: WebViewAssetLoader,
    ) : WebViewClient() {
        override fun shouldInterceptRequest(
            view: WebView?,
            request: WebResourceRequest?,
        ): WebResourceResponse? {
            val url = request?.url ?: return null
            return if (HelixAssets.isAppAssetUrl(url.toString())) {
                assetLoader.shouldInterceptRequest(url)
            } else {
                null
            }
        }

        override fun shouldOverrideUrlLoading(
            view: WebView?,
            request: WebResourceRequest?,
        ): Boolean {
            val uri = request?.url ?: return false
            return handleUrlOverride(uri)
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            injectBridgeScript()
            pendingPairingTarget?.let { target ->
                pendingPairingTarget = null
                dispatchPairing(target)
            }
            pendingNotificationId?.let { id ->
                pendingNotificationId = null
                dispatchNotificationClick(id)
            }
            // Pending notification session ids are consumed by the web app through
            // HelixAndroid.consumeOpenSession() once its listener is installed.
        }

        override fun onReceivedError(
            view: WebView?,
            request: WebResourceRequest?,
            error: WebResourceError?,
        ) {
            if (request?.isForMainFrame == true) {
                Log.e(TAG, "Main frame error ${error?.errorCode}: ${error?.description}")
            }
        }
    }

    private inner class HelixChromeClient : WebChromeClient() {
        override fun onShowFileChooser(
            webView: WebView?,
            filePathCallback: ValueCallback<Array<Uri>>?,
            fileChooserParams: FileChooserParams?,
        ): Boolean {
            pendingFileChooser?.onReceiveValue(null)
            pendingFileChooser = filePathCallback
            return try {
                val multiple = fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    if (multiple) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
                fileChooserLauncher.launch(Intent.createChooser(intent, getString(R.string.choose_file)))
                true
            } catch (_: Throwable) {
                pendingFileChooser = null
                filePathCallback?.onReceiveValue(null)
                false
            }
        }

        override fun onPermissionRequest(request: PermissionRequest?) {
            request?.deny()
        }

        override fun onGeolocationPermissionsShowPrompt(
            origin: String?,
            callback: GeolocationPermissions.Callback?,
        ) {
            callback?.invoke(origin, false, false)
        }

        override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
            if (BuildConfig.DEBUG) {
                Log.d(
                    TAG,
                    "[web] ${consoleMessage?.message()} @${consoleMessage?.sourceId()}:${consoleMessage?.lineNumber()}",
                )
            }
            return true
        }
    }

    private fun handleUrlOverride(uri: Uri): Boolean {
        if (HelixAssets.isAppAssetUrl(uri.toString())) return false
        return when (uri.scheme?.lowercase()) {
            "http", "https", "mailto", "tel", "sms" -> {
                openExternalUrl(uri.toString())
                true
            }
            "blob", "data" -> false
            else -> true
        }
    }

    private fun deliverFileChooserResult(resultCode: Int, data: Intent?) {
        val callback = pendingFileChooser
        pendingFileChooser = null
        if (callback == null) return
        if (resultCode != RESULT_OK || data == null) {
            callback.onReceiveValue(null)
            return
        }
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                clip.getItemAt(index)?.uri?.let { uris.add(it) }
            }
        }
        if (uris.isEmpty()) {
            data.data?.let { uris.add(it) }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    fun launchQrScanner() {
        runOnUiThread {
            try {
                qrScannerLauncher.launch(Intent(this, QrScannerActivity::class.java))
            } catch (_: Throwable) {
                Toast.makeText(this, R.string.qr_scanner_camera_unavailable, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun handleScannedQr(raw: String?) {
        val target = raw?.let { PairingUri.parseScanned(it) }
        if (target == null) {
            Toast.makeText(this, R.string.qr_scanner_invalid, Toast.LENGTH_SHORT).show()
            return
        }
        dispatchPairing(target)
    }

    private fun dispatchPairing(target: PairingTarget) {
        runOnUiThread {
            val js = "window.dispatchEvent(new CustomEvent('helix-android-pairing',{detail:{url:${
                JSONObject.quote(target.serverUrl ?: "")
            },code:${JSONObject.quote(target.code)}}}))"
            webView.evaluateJavascript(js, null)
        }
    }

    @Synchronized
    fun consumePendingOpenSession(): String {
        val sessionId = pendingOpenSessionId?.trim().orEmpty()
        if (sessionId.isEmpty()) return ""
        val backendId = pendingOpenBackendId.orEmpty()
        pendingOpenSessionId = null
        pendingOpenBackendId = null
        return JSONObject()
            .put("sessionId", sessionId)
            .put("backendId", backendId)
            .toString()
    }

    private fun dispatchOpenSession(sessionId: String, backendId: String) {
        runOnUiThread {
            val js = "window.dispatchEvent(new CustomEvent('helix-android-open-session',{detail:{sessionId:${
                JSONObject.quote(sessionId)
            },backendId:${JSONObject.quote(backendId)}}}))"
            webView.evaluateJavascript(js, null)
        }
    }

    private fun dispatchNotificationPermission(permission: String) {
        runOnUiThread {
            val js = "window.dispatchEvent(new CustomEvent('helix-android-notification-permission',{detail:{permission:${
                JSONObject.quote(permission)
            }}}))"
            webView.evaluateJavascript(js, null)
        }
    }

    private fun dispatchNotificationClick(id: String) {
        runOnUiThread {
            val js = "if(typeof window.__helixAndroidNotificationClick==='function'){window.__helixAndroidNotificationClick(${
                JSONObject.quote(id)
            });}"
            webView.evaluateJavascript(js, null)
        }
    }

    fun requestNotificationPermission() {
        runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                dispatchNotificationPermission(notifications.permissionState())
            }
        }
    }

    fun applyWebTheme(dark: Boolean, cssColor: String) {
        val color = ThemeColorParser.parse(cssColor) ?: return
        HelixThemePreferences.save(applicationContext, dark, color)
        runOnUiThread {
            applyThemeChrome(dark, color)
        }
    }

    private fun applyThemeChrome(dark: Boolean, color: Int) {
        root.setBackgroundColor(color)
        window.decorView.setBackgroundColor(color)
        window.setBackgroundDrawable(ColorDrawable(color))
        webView.setBackgroundColor(color)
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @Suppress("DEPRECATION")
            window.statusBarColor = color
            @Suppress("DEPRECATION")
            window.navigationBarColor = color
        }
    }

    fun showToast(message: String) {
        runOnUiThread {
            Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
        }
    }

    fun openExternalUrl(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.external_link_unavailable, Toast.LENGTH_SHORT).show()
        } catch (_: Throwable) {
            Toast.makeText(this, R.string.external_link_unavailable, Toast.LENGTH_SHORT).show()
        }
    }

    fun openDownloadedFile(uriString: String) {
        runOnUiThread {
            val uri = Uri.parse(uriString)
            val mime = contentResolver.getType(uri) ?: "*/*"
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, mime)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                startActivity(intent)
            } catch (_: ActivityNotFoundException) {
                Toast.makeText(this, R.string.file_open_failed, Toast.LENGTH_SHORT).show()
            } catch (_: Throwable) {
                Toast.makeText(this, R.string.file_open_failed, Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun openDownloadsFolder() {
        runOnUiThread {
            try {
                val intent = Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
            } catch (_: Throwable) {
                Toast.makeText(this, R.string.file_open_failed, Toast.LENGTH_SHORT).show()
            }
        }
    }

    override fun onDestroy() {
        pendingFileChooser?.onReceiveValue(null)
        pendingFileChooser = null
        webView.removeJavascriptInterface("HelixAndroid")
        root.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }
}
