package com.piyush.monarch

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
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
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var rootContainer: FrameLayout

    private val openModalCount = AtomicInteger(0)
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingBackFallback: Runnable? = null
    private var otaBootWatchdog: Runnable? = null

    @Volatile
    private var otaBootConfirmed: Boolean = false

    @Volatile
    private var pendingRollbackNotice: JSONObject? = null

    private var cachedSupportsPrimitives: Boolean = false
    private var cachedHasVibrator: Boolean = false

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

    private fun appPrefs() = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Apply any staged OTA bundle atomically before WebView serves initial route.
        OtaUpdater.activatePendingIfAvailable(this)
        RestTimerReceiver.ensureChannel(this)
        requestNotificationPermissionIfNeeded()
        cacheVibratorCapabilities()

        val initialHex = appPrefs().getString(KEY_THEME_SURFACE0, DEFAULT_SURFACE0_HEX) ?: DEFAULT_SURFACE0_HEX
        val bgColor = parseSafeColor(initialHex)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        applySystemColorsInternal(bgColor)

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

        rootContainer = FrameLayout(this).apply {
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
                    if (openModalCount.get() > 0) {
                        cancelBackFallback()
                        val fallback = Runnable {
                            pendingBackFallback = null
                            if (isFinishing || isDestroyed) return@Runnable
                            openModalCount.set(0)
                            if (webView.canGoBack()) {
                                webView.goBack()
                            } else {
                                isEnabled = false
                                onBackPressedDispatcher.onBackPressed()
                            }
                        }
                        pendingBackFallback = fallback
                        mainHandler.postDelayed(fallback, BACK_FALLBACK_TIMEOUT_MS)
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

        loadBundleWithWatchdog()
    }

    override fun onResume() {
        super.onResume()
        isAppInForeground.set(true)
        dispatchJsEvent("monarch:resume", JSONObject())
    }

    override fun onPause() {
        isAppInForeground.set(false)
        super.onPause()
    }

    override fun onDestroy() {
        isAppInForeground.set(false)
        cancelOtaWatchdog()
        cancelBackFallback()
        webView.removeJavascriptInterface("MonarchNative")
        webView.destroy()
        super.onDestroy()
    }

    private fun loadBundleWithWatchdog() {
        cancelOtaWatchdog()
        otaBootConfirmed = false
        if (OtaUpdater.hasActiveBundle(this)) {
            val allowed = OtaUpdater.beginBootAttempt(this)
            if (!allowed) {
                performOtaRollback("Repeated unconfirmed OTA boot", reload = false)
            } else {
                val watchdog = Runnable {
                    if (isFinishing || isDestroyed || otaBootConfirmed) return@Runnable
                    performOtaRollback("OTA boot watchdog timeout (8s)", reload = true)
                }
                otaBootWatchdog = watchdog
                mainHandler.postDelayed(watchdog, OTA_BOOT_WATCHDOG_MS)
            }
        }
        webView.loadUrl(BASE_URL)
    }

    private fun cancelOtaWatchdog() {
        otaBootWatchdog?.let { mainHandler.removeCallbacks(it) }
        otaBootWatchdog = null
    }

    private fun cancelBackFallback() {
        pendingBackFallback?.let { mainHandler.removeCallbacks(it) }
        pendingBackFallback = null
    }

    private fun performOtaRollback(reason: String, reload: Boolean) {
        cancelOtaWatchdog()
        val (restoredVersion, cause) = OtaUpdater.rollbackOta(this, reason)
        pendingRollbackNotice = JSONObject().apply {
            put("restoredVersion", restoredVersion ?: JSONObject.NULL)
            put("reason", cause)
        }
        if (reload) {
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                webView.clearCache(true)
                webView.loadUrl(BASE_URL)
            }
        }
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

    private fun parseSafeColor(hex: String): Int {
        return try {
            Color.parseColor(hex.trim())
        } catch (_: Exception) {
            Color.parseColor(DEFAULT_SURFACE0_HEX)
        }
    }

    private fun applySystemColorsInternal(color: Int) {
        val r = Color.red(color) / 255.0
        val g = Color.green(color) / 255.0
        val b = Color.blue(color) / 255.0
        val luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
        val isLight = luminance > 0.55

        val insetsController = WindowCompat.getInsetsController(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = isLight
        insetsController.isAppearanceLightNavigationBars = isLight
        window.decorView.setBackgroundColor(color)
        @Suppress("DEPRECATION")
        run {
            window.statusBarColor = color
            window.navigationBarColor = color
        }
        if (::rootContainer.isInitialized) {
            rootContainer.setBackgroundColor(color)
        }
        if (::webView.isInitialized) {
            webView.setBackgroundColor(color)
        }
    }

    private fun resolveVibrator(): Vibrator? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                getSystemService(VibratorManager::class.java)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Vibrator::class.java)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun cacheVibratorCapabilities() {
        val vibrator = resolveVibrator()
        if (vibrator == null || !vibrator.hasVibrator()) {
            cachedHasVibrator = false
            cachedSupportsPrimitives = false
            return
        }
        cachedHasVibrator = true
        cachedSupportsPrimitives = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                vibrator.areAllPrimitivesSupported(
                    VibrationEffect.Composition.PRIMITIVE_CLICK,
                    VibrationEffect.Composition.PRIMITIVE_TICK,
                    VibrationEffect.Composition.PRIMITIVE_THUD,
                    VibrationEffect.Composition.PRIMITIVE_QUICK_RISE,
                    VibrationEffect.Composition.PRIMITIVE_QUICK_FALL,
                    VibrationEffect.Composition.PRIMITIVE_LOW_TICK
                )
            } catch (_: Exception) {
                false
            }
        } else {
            false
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
        if (!cachedHasVibrator) return
        val hapticMode = appPrefs().getString(KEY_HAPTIC_MODE, "full") ?: "full"
        if (hapticMode == "off") return

        val vibrator = resolveVibrator() ?: return
        val scale = if (hapticMode == "subtle") 0.45f else 1.0f

        val isMediaCue = when (kind) {
            "quest", "seal", "omad_seal", "levelup", "boss_shatter", "shatter",
            "shadow_arise", "arise", "fail" -> true
            else -> false
        }

        val effect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && cachedSupportsPrimitives) {
            buildCompositionEffect(kind, scale)
        } else {
            buildWaveformFallbackEffect(kind, scale)
        } ?: return

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val usage = if (isMediaCue) {
                    VibrationAttributes.USAGE_MEDIA
                } else {
                    VibrationAttributes.USAGE_TOUCH
                }
                val attrs = VibrationAttributes.Builder().setUsage(usage).build()
                vibrator.vibrate(effect, attrs)
            } else {
                vibrator.vibrate(effect)
            }
        } catch (_: Exception) {
            // Haptics optional
        }
    }

    private fun buildCompositionEffect(kind: String, scale: Float): VibrationEffect? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
        val comp = VibrationEffect.startComposition()
        fun s(base: Float): Float = (base * scale).coerceIn(0.15f, 1.0f)

        when (kind) {
            "tick" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, s(0.55f))
            }
            "set", "heavy", "crit" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, s(0.85f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, s(0.70f), 25)
            }
            "quest" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, s(0.75f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, s(0.95f), 35)
            }
            "seal", "omad_seal" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, s(0.82f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_FALL, s(0.75f), 45)
            }
            "boss_shatter", "shatter" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, s(1.0f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_FALL, s(0.90f), 30)
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, s(1.0f), 45)
            }
            "levelup" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, s(0.80f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, s(0.90f), 45)
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, s(1.0f), 40)
            }
            "shadow_arise", "arise" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, s(0.68f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, s(0.85f), 40)
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, s(0.95f), 35)
            }
            "fail" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, s(0.78f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_FALL, s(0.72f), 60)
            }
            "urge" -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, s(0.45f))
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, s(0.55f), 70)
            }
            else -> {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, s(0.60f))
            }
        }
        return comp.compose()
    }

    private fun buildWaveformFallbackEffect(kind: String, scale: Float): VibrationEffect {
        fun amp(base: Int): Int = (base * scale).toInt().coerceIn(25, 255)
        return when (kind) {
            "tick" -> VibrationEffect.createOneShot(14L, amp(120))
            "set", "heavy", "crit" -> VibrationEffect.createWaveform(
                longArrayOf(0L, 18L, 25L, 26L),
                intArrayOf(0, amp(190), 0, amp(220)),
                -1
            )
            "quest" -> VibrationEffect.createWaveform(
                longArrayOf(0L, 28L, 35L, 48L),
                intArrayOf(0, amp(170), 0, amp(230)),
                -1
            )
            "seal", "omad_seal" -> VibrationEffect.createWaveform(
                longArrayOf(0L, 36L, 40L, 60L),
                intArrayOf(0, amp(210), 0, amp(180)),
                -1
            )
            "boss_shatter", "shatter" -> VibrationEffect.createWaveform(
                longArrayOf(0L, 45L, 30L, 40L, 35L, 75L),
                intArrayOf(0, amp(255), 0, amp(220), 0, amp(255)),
                -1
            )
            "levelup", "shadow_arise", "arise" -> VibrationEffect.createWaveform(
                longArrayOf(0L, 40L, 35L, 45L, 35L, 85L),
                intArrayOf(0, amp(180), 0, amp(220), 0, amp(255)),
                -1
            )
            "fail" -> VibrationEffect.createWaveform(
                longArrayOf(0L, 35L, 55L, 50L),
                intArrayOf(0, amp(180), 0, amp(140)),
                -1
            )
            "urge" -> VibrationEffect.createWaveform(
                longArrayOf(0L, 16L, 70L, 24L),
                intArrayOf(0, amp(110), 0, amp(130)),
                -1
            )
            else -> VibrationEffect.createOneShot(18L, amp(140))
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
        fun setAudioPrefs(audioMuted: Boolean, hapticMode: String) {
            val normalizedMode = when (hapticMode.trim().lowercase()) {
                "subtle", "off" -> hapticMode.trim().lowercase()
                else -> "full"
            }
            appPrefs().edit()
                .putBoolean(KEY_AUDIO_MUTED, audioMuted)
                .putString(KEY_HAPTIC_MODE, normalizedMode)
                .apply()
        }

        @JavascriptInterface
        fun setSystemThemeColor(surface0Hex: String) {
            val clean = surface0Hex.trim()
            if (!clean.matches(Regex("^#[0-9a-fA-F]{6}$"))) return
            appPrefs().edit().putString(KEY_THEME_SURFACE0, clean).apply()
            val color = parseSafeColor(clean)
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    applySystemColorsInternal(color)
                }
            }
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
        fun canScheduleExactAlarms(): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
            return getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() == true
        }

        @JavascriptInterface
        fun openExactAlarmSettings() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                try {
                    val intent = Intent(
                        Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:$packageName")
                    )
                    startActivity(intent)
                } catch (_: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
                    } catch (_: Exception) {
                        // Settings activity unavailable
                    }
                }
            }
        }

        @JavascriptInterface
        fun setOpenModalCount(count: Int) {
            openModalCount.set(count.coerceAtLeast(0))
            mainHandler.post { cancelBackFallback() }
        }

        @JavascriptInterface
        fun notifyAppBooted() {
            otaBootConfirmed = true
            mainHandler.post { cancelOtaWatchdog() }
            OtaUpdater.confirmAppBooted(this@MainActivity)
            val pendingNotice = pendingRollbackNotice
            if (pendingNotice != null) {
                pendingRollbackNotice = null
                dispatchJsEvent("monarch:ota-rollback", pendingNotice)
            }
        }

        @JavascriptInterface
        fun reportBootCrash(reason: String) {
            if (!OtaUpdater.hasActiveBundle(this@MainActivity)) return
            performOtaRollback(reason.takeIf { it.isNotBlank() } ?: "JS boot crash", reload = true)
        }

        @JavascriptInterface
        fun checkOtaUpdate() {
            checkOtaUpdateWithNotify(false)
        }

        @JavascriptInterface
        fun checkOtaUpdateWithNotify(manual: Boolean) {
            OtaUpdater.checkAndDownload(
                context = this@MainActivity,
                manual = manual,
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
                    loadBundleWithWatchdog()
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

            val opened = OtaUpdater.openBundleStream(this@MainActivity, candidates)
                ?: return notFoundResponse()

            val (stream, relPath) = opened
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
                "ogg" -> "audio/ogg"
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
        const val PREFS_NAME = "monarch_prefs"
        const val KEY_AUDIO_MUTED = "audioMuted"
        const val KEY_HAPTIC_MODE = "hapticMode"
        private const val KEY_THEME_SURFACE0 = "themeSurface0"
        private const val DEFAULT_SURFACE0_HEX = "#04070F"
        private const val BACK_FALLBACK_TIMEOUT_MS = 300L
        private const val OTA_BOOT_WATCHDOG_MS = 8_000L

        @JvmField
        val isAppInForeground: AtomicBoolean = AtomicBoolean(false)
    }
}
