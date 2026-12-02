package com.piyush.monarch

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FileInputStream
import java.io.InputStream

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @Volatile
    private var openModalCount: Int = 0

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { _ -> }

    private val healthConnectPermissionLauncher =
        registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
            val grantedCount = HealthConnectBridge.REQUIRED_PERMISSIONS.count { it in granted }
            val requiredCount = HealthConnectBridge.REQUIRED_PERMISSIONS.size
            val allGranted = grantedCount >= requiredCount
            dispatchJsEvent(
                "monarch:hc-permissions",
                JSONObject().apply {
                    put("grantedCount", grantedCount)
                    put("requiredCount", requiredCount)
                    put("allGranted", allGranted)
                }
            )
            if (granted.isNotEmpty()) {
                syncHealthConnectInternal(14)
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Apply any staged OTA bundle cleanly before WebView loads initial page.
        OtaUpdater.activatePendingIfAvailable(this)
        RestTimerReceiver.ensureChannel(this)
        requestNotificationPermissionIfNeeded()

        val bgColor = Color.parseColor("#04070F")
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val insetsController = WindowCompat.getInsetsController(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = false
        insetsController.isAppearanceLightNavigationBars = false
        window.decorView.setBackgroundColor(bgColor)

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(bgColor)
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(MonarchNativeBridge(), "MonarchNative")
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = MonarchWebViewClient()

        val rootContainer = FrameLayout(this).apply {
            setBackgroundColor(bgColor)
            addView(webView)
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            val statusBarsFixed = windowInsets.getInsetsIgnoringVisibility(
                WindowInsetsCompat.Type.statusBars()
            )
            val cutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val topInset = maxOf(bars.top, statusBarsFixed.top, cutout.top)
            view.setPadding(bars.left, topInset, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(rootContainer)
        ViewCompat.requestApplyInsets(rootContainer)
        rootContainer.post { ViewCompat.requestApplyInsets(rootContainer) }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (openModalCount > 0) {
                        dispatchJsEvent("monarch:back", JSONObject())
                        return
                    }
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )

        webView.loadUrl(BASE_URL)
    }

    override fun onDestroy() {
        webView.removeJavascriptInterface("MonarchNative")
        webView.destroy()
        super.onDestroy()
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun dispatchJsEvent(eventName: String, detail: JSONObject) {
        val eventLiteral = JSONObject.quote(eventName)
        val detailLiteral = JSONObject.quote(detail.toString())
        val script =
            "window.dispatchEvent(new CustomEvent($eventLiteral, { detail: JSON.parse($detailLiteral) }));"
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                webView.evaluateJavascript(script, null)
            }
        }
    }

    private fun syncHealthConnectInternal(daysBack: Int) {
        lifecycleScope.launch(Dispatchers.IO) {
            val result = HealthConnectBridge.syncRecentDays(this@MainActivity, daysBack)
            dispatchJsEvent("monarch:hc-data", result)
        }
    }

    private fun openHealthConnectPlayStore() {
        val providerPackage = "com.google.android.apps.healthdata"
        val marketIntent = Intent(
            Intent.ACTION_VIEW,
            Uri.parse("market://details?id=$providerPackage&url=healthconnect%3A%2F%2Fonboarding")
        ).apply {
            setPackage("com.android.vending")
            putExtra("overlay", true)
            putExtra("callerId", packageName)
        }
        try {
            startActivity(marketIntent)
            return
        } catch (_: Exception) {
            // Fall back to Play Store HTTPS link
        }
        try {
            startActivity(
                Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("https://play.google.com/store/apps/details?id=$providerPackage")
                )
            )
        } catch (_: Exception) {
            // No browser or Play Store installed
        }
    }

    private fun triggerVibration(kind: String) {
        val effect = when (kind) {
            "tick" -> VibrationEffect.createOneShot(15L, VibrationEffect.DEFAULT_AMPLITUDE)
            "set", "heavy", "crit" ->
                VibrationEffect.createOneShot(40L, VibrationEffect.DEFAULT_AMPLITUDE)
            "quest", "seal" ->
                VibrationEffect.createWaveform(longArrayOf(0L, 35L, 35L, 65L), -1)
            "levelup" ->
                VibrationEffect.createWaveform(longArrayOf(0L, 50L, 35L, 50L, 35L, 110L), -1)
            else -> VibrationEffect.createOneShot(20L, VibrationEffect.DEFAULT_AMPLITUDE)
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = getSystemService(VibratorManager::class.java)
                vm?.defaultVibrator?.vibrate(effect)
            } else {
                @Suppress("DEPRECATION")
                val vibrator = getSystemService(Vibrator::class.java)
                vibrator?.vibrate(effect)
            }
        } catch (_: Exception) {
            // Haptics optional
        }
    }

    private inner class MonarchNativeBridge {

        @JavascriptInterface
        fun getAppInfo(): String {
            return JSONObject().apply {
                put("versionName", BuildConfig.VERSION_NAME)
                put("versionCode", BuildConfig.VERSION_CODE)
                put("activeOtaVersion", OtaUpdater.getActiveOtaVersion(this@MainActivity) ?: JSONObject.NULL)
                put("pendingOtaVersion", OtaUpdater.getPendingOtaVersion(this@MainActivity) ?: JSONObject.NULL)
            }.toString()
        }

        @JavascriptInterface
        fun haptic(kind: String) {
            triggerVibration(kind)
        }

        @JavascriptInterface
        fun keepScreenOn(enabled: Boolean) {
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }

        @JavascriptInterface
        fun scheduleRestNotification(delaySec: Int, title: String, body: String) {
            RestTimerReceiver.schedule(this@MainActivity, delaySec, title, body)
        }

        @JavascriptInterface
        fun cancelRestNotification() {
            RestTimerReceiver.cancel(this@MainActivity)
        }

        @JavascriptInterface
        fun setOpenModalCount(count: Int) {
            openModalCount = count.coerceAtLeast(0)
        }

        @JavascriptInterface
        fun checkOtaUpdate() {
            OtaUpdater.checkAndDownload(
                context = this@MainActivity,
                onReady = { version ->
                    dispatchJsEvent(
                        "monarch:ota-ready",
                        JSONObject().apply {
                            put("version", version)
                        }
                    )
                },
                onStatus = { status, message, notify ->
                    dispatchJsEvent(
                        "monarch:ota-status",
                        JSONObject().apply {
                            put("status", status)
                            put("message", message)
                            put("notify", notify)
                        }
                    )
                }
            )
        }

        @JavascriptInterface
        fun applyOtaUpdate() {
            val activated = OtaUpdater.activatePendingIfAvailable(this@MainActivity)
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (activated) {
                    webView.clearCache(true)
                    webView.loadUrl(BASE_URL)
                } else {
                    dispatchJsEvent(
                        "monarch:ota-status",
                        JSONObject().apply {
                            put("status", "idle")
                            put("message", "No pending OTA bundle to apply.")
                            put("notify", false)
                        }
                    )
                }
            }
        }

        @JavascriptInterface
        fun getHealthConnectStatus(): String {
            return HealthConnectBridge.getStatus(this@MainActivity).toString()
        }

        @JavascriptInterface
        fun requestHealthConnectPermissions() {
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                when (HealthConnectClient.getSdkStatus(this@MainActivity)) {
                    HealthConnectClient.SDK_AVAILABLE -> {
                        healthConnectPermissionLauncher.launch(HealthConnectBridge.REQUIRED_PERMISSIONS)
                    }
                    HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                        openHealthConnectPlayStore()
                        dispatchJsEvent(
                            "monarch:hc-permissions",
                            HealthConnectBridge.getStatus(this@MainActivity)
                        )
                    }
                    else -> {
                        dispatchJsEvent(
                            "monarch:hc-permissions",
                            HealthConnectBridge.getStatus(this@MainActivity)
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun syncHealthConnect(daysBack: Int) {
            syncHealthConnectInternal(daysBack)
        }
    }

    private inner class MonarchWebViewClient : WebViewClient() {

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url ?: return false
            if (uri.scheme == "https" && uri.host == LOCAL_HOST) {
                return false
            }
            openExternalUri(uri)
            return true
        }

        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest
        ): WebResourceResponse? {
            val uri = request.url ?: return null
            if (uri.scheme != "https" || uri.host != LOCAL_HOST) {
                return null
            }

            val candidates = resolveCandidatePaths(uri.path)
            if (candidates.isEmpty()) {
                return notFoundResponse()
            }

            val useOta = OtaUpdater.hasActiveBundle(this@MainActivity)
            for (relPath in candidates) {
                val stream = openBundleStream(relPath, useOta) ?: continue
                val mimeType = mimeTypeFor(relPath)
                val encoding = if (isTextMime(mimeType)) "utf-8" else null
                val headers = mutableMapOf<String, String>()
                headers["Access-Control-Allow-Origin"] = "https://monarch.local"
                if (mimeType == "text/html" || mimeType == "text/plain" || mimeType == "application/json") {
                    headers["Cache-Control"] = "no-store"
                } else {
                    headers["Cache-Control"] = "public, max-age=31536000, immutable"
                }
                return WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream)
            }

            return notFoundResponse()
        }

        private fun openBundleStream(relPath: String, useOta: Boolean): InputStream? {
            if (useOta) {
                val activeFile = OtaUpdater.resolveActiveFile(this@MainActivity, relPath)
                if (activeFile != null) {
                    return try {
                        FileInputStream(activeFile)
                    } catch (_: Exception) {
                        null
                    }
                }
                return null
            }
            return try {
                assets.open("www/$relPath")
            } catch (_: Exception) {
                null
            }
        }

        private fun openExternalUri(uri: Uri) {
            val scheme = uri.scheme?.lowercase() ?: return
            if (scheme != "https" && scheme != "http" && scheme != "mailto" && scheme != "tel") {
                return
            }
            try {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
            } catch (_: Exception) {
                // No external handler installed
            }
        }

        private fun resolveCandidatePaths(rawPath: String?): List<String> {
            val clean = (rawPath ?: "/")
                .substringBefore("?")
                .substringBefore("#")
                .trim()
            val segments = clean.split("/").filter { it.isNotEmpty() }
            if (segments.any { it == "." || it == ".." }) {
                return emptyList()
            }
            if (segments.isEmpty()) {
                return listOf("index.html")
            }
            val joined = segments.joinToString("/")
            if (joined == "sw.js") {
                return emptyList()
            }
            return if (segments.last().contains('.')) {
                listOf(joined)
            } else {
                listOf("$joined.html", "$joined/index.html", "index.html")
            }
        }

        private fun mimeTypeFor(path: String): String {
            val ext = path.substringAfterLast('.', "").lowercase()
            return when (ext) {
                "html" -> "text/html"
                "js", "mjs" -> "application/javascript"
                "css" -> "text/css"
                "json" -> "application/json"
                "txt" -> "text/plain"
                "woff2" -> "font/woff2"
                "woff" -> "font/woff"
                "png" -> "image/png"
                "svg" -> "image/svg+xml"
                "ico" -> "image/x-icon"
                "webp" -> "image/webp"
                else -> "application/octet-stream"
            }
        }

        private fun isTextMime(mime: String): Boolean =
            mime.startsWith("text/") ||
                mime == "application/javascript" ||
                mime == "application/json" ||
                mime == "image/svg+xml"

        private fun notFoundResponse(): WebResourceResponse =
            WebResourceResponse(
                "text/plain",
                "utf-8",
                404,
                "Not Found",
                mapOf("Cache-Control" to "no-store"),
                ByteArrayInputStream(ByteArray(0))
            )
    }

    companion object {
        private const val LOCAL_HOST = "monarch.local"
        private const val BASE_URL = "https://monarch.local/"
    }
}
