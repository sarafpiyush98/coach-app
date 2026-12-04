package com.piyush.monarch

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream

object OtaUpdater {
    const val VERSION_URL = "https://coach-app-bice.vercel.app/ota/version.json"
    private const val DEFAULT_BUNDLE_URL = "https://coach-app-bice.vercel.app/ota/bundle.zip"
    private const val PREFS_NAME = "monarch_ota"
    private const val KEY_ACTIVE_VERSION = "active_ota_version"
    private const val KEY_ACTIVE_VERSION_CODE = "active_ota_version_code"
    private const val KEY_PENDING_VERSION = "pending_ota_version"
    private const val KEY_PENDING_VERSION_CODE = "pending_ota_version_code"
    private const val KEY_PREV_VERSION = "prev_ota_version"
    private const val KEY_PREV_VERSION_CODE = "prev_ota_version_code"
    private const val KEY_FAILED_VERSION = "failed_ota_version"
    private const val KEY_BOOT_ATTEMPTS = "ota_boot_attempts"
    private const val MAX_BOOT_ATTEMPTS = 2

    private val otaLock = Any()
    private val isChecking = AtomicBoolean(false)
    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun otaRoot(context: Context): File = File(context.applicationContext.filesDir, "ota")
    private fun downloadZipFile(context: Context): File = File(otaRoot(context), "download.zip")
    private fun stagingDir(context: Context): File = File(otaRoot(context), "staging")
    private fun readyDir(context: Context): File = File(otaRoot(context), "ready")
    private fun activeDir(context: Context): File = File(otaRoot(context), "active")
    private fun prevDir(context: Context): File = File(otaRoot(context), "active_prev")

    fun hasActiveBundle(context: Context): Boolean {
        synchronized(otaLock) {
            return File(activeDir(context), "index.html").isFile
        }
    }

    fun hasReadyBundle(context: Context): Boolean {
        synchronized(otaLock) {
            return File(readyDir(context), "index.html").isFile
        }
    }

    fun getActiveOtaVersion(context: Context): String? {
        synchronized(otaLock) {
            if (!File(activeDir(context), "index.html").isFile) return null
            val value = prefs(context).getString(KEY_ACTIVE_VERSION, null)?.trim()
            return if (value.isNullOrEmpty()) null else value
        }
    }

    fun getPendingOtaVersion(context: Context): String? {
        synchronized(otaLock) {
            if (!File(readyDir(context), "index.html").isFile) return null
            val value = prefs(context).getString(KEY_PENDING_VERSION, null)?.trim()
            return if (value.isNullOrEmpty()) null else value
        }
    }

    fun openBundleStream(
        context: Context,
        candidates: List<String>
    ): Pair<InputStream, String>? {
        val appContext = context.applicationContext
        synchronized(otaLock) {
            val activeRoot = activeDir(appContext)
            if (File(activeRoot, "index.html").isFile) {
                for (relPath in candidates) {
                    val cleanRel = relPath.trimStart('/')
                    if (cleanRel.isEmpty()) continue
                    val resolved = resolveActiveFileLocked(activeRoot, cleanRel) ?: continue
                    try {
                        return FileInputStream(resolved) to relPath
                    } catch (_: Exception) {
                        continue
                    }
                }
                return null
            }
        }

        for (relPath in candidates) {
            val cleanRel = relPath.trimStart('/')
            if (cleanRel.isEmpty()) continue
            try {
                return appContext.assets.open("www/$cleanRel") to relPath
            } catch (_: Exception) {
                continue
            }
        }
        return null
    }

    fun resolveActiveFile(context: Context, relPath: String): File? {
        synchronized(otaLock) {
            return resolveActiveFileLocked(activeDir(context), relPath.trimStart('/'))
        }
    }

    private fun resolveActiveFileLocked(root: File, cleanRel: String): File? {
        if (!File(root, "index.html").isFile) return null
        if (cleanRel.isEmpty()) return null
        return try {
            val canonicalRoot = root.canonicalPath
            val candidate = File(root, cleanRel)
            val canonicalCandidate = candidate.canonicalPath
            if (!canonicalCandidate.startsWith(canonicalRoot + File.separator)) {
                null
            } else if (candidate.isFile) {
                candidate
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    fun activatePendingIfAvailable(context: Context): Boolean {
        val appContext = context.applicationContext
        synchronized(otaLock) {
            val sharedPrefs = prefs(appContext)
            val active = activeDir(appContext)
            val prev = prevDir(appContext)
            val storedActiveCode = sharedPrefs.getInt(KEY_ACTIVE_VERSION_CODE, 0)
            if (File(active, "index.html").isFile &&
                storedActiveCode > 0 &&
                storedActiveCode < BuildConfig.VERSION_CODE
            ) {
                active.deleteRecursively()
                prev.deleteRecursively()
                sharedPrefs.edit()
                    .remove(KEY_ACTIVE_VERSION)
                    .remove(KEY_ACTIVE_VERSION_CODE)
                    .remove(KEY_PREV_VERSION)
                    .remove(KEY_PREV_VERSION_CODE)
                    .putInt(KEY_BOOT_ATTEMPTS, 0)
                    .commit()
            }

            val ready = readyDir(appContext)
            if (!File(ready, "index.html").isFile || !File(ready, "_next").isDirectory) {
                return false
            }

            prev.deleteRecursively()

            var movedPrevFromActive = false
            val existingActiveVersion = sharedPrefs.getString(KEY_ACTIVE_VERSION, null)?.trim()
            val existingActiveCode = sharedPrefs.getInt(KEY_ACTIVE_VERSION_CODE, 0)
            if (active.exists()) {
                if (!moveDir(active, prev)) {
                    prev.deleteRecursively()
                    return false
                }
                movedPrevFromActive = !existingActiveVersion.isNullOrEmpty()
            }

            if (!moveDir(ready, active) || !File(active, "index.html").isFile) {
                active.deleteRecursively()
                if (prev.exists()) {
                    moveDir(prev, active)
                }
                return false
            }

            val pendingVersion = sharedPrefs.getString(KEY_PENDING_VERSION, null)?.trim()
            val pendingVersionCode = sharedPrefs.getInt(KEY_PENDING_VERSION_CODE, BuildConfig.VERSION_CODE)
            val editor = sharedPrefs.edit()
                .remove(KEY_PENDING_VERSION)
                .remove(KEY_PENDING_VERSION_CODE)
                .putInt(KEY_BOOT_ATTEMPTS, 0)

            if (movedPrevFromActive && !existingActiveVersion.isNullOrEmpty()) {
                editor.putString(KEY_PREV_VERSION, existingActiveVersion)
                editor.putInt(KEY_PREV_VERSION_CODE, existingActiveCode)
            } else {
                editor.remove(KEY_PREV_VERSION)
                editor.remove(KEY_PREV_VERSION_CODE)
            }

            if (!pendingVersion.isNullOrEmpty()) {
                editor.putString(KEY_ACTIVE_VERSION, pendingVersion)
                editor.putInt(KEY_ACTIVE_VERSION_CODE, pendingVersionCode)
            }
            editor.commit()
            return true
        }
    }

    /**
     * Increments consecutive unconfirmed OTA boot attempts before loading active bundle.
     * Returns true if attempt is within limit; false if exceeded (caller should roll back).
     */
    fun beginBootAttempt(context: Context): Boolean {
        val appContext = context.applicationContext
        synchronized(otaLock) {
            if (!File(activeDir(appContext), "index.html").isFile) {
                return true
            }
            val sharedPrefs = prefs(appContext)
            val nextAttempts = sharedPrefs.getInt(KEY_BOOT_ATTEMPTS, 0) + 1
            sharedPrefs.edit().putInt(KEY_BOOT_ATTEMPTS, nextAttempts).commit()
            return nextAttempts < MAX_BOOT_ATTEMPTS
        }
    }

    fun confirmAppBooted(context: Context) {
        val appContext = context.applicationContext
        synchronized(otaLock) {
            prevDir(appContext).deleteRecursively()
            prefs(appContext).edit()
                .putInt(KEY_BOOT_ATTEMPTS, 0)
                .remove(KEY_PREV_VERSION)
                .remove(KEY_PREV_VERSION_CODE)
                .commit()
        }
    }

    fun rollbackOta(context: Context, reason: String): Pair<String?, String> {
        val appContext = context.applicationContext
        synchronized(otaLock) {
            val sharedPrefs = prefs(appContext)
            val active = activeDir(appContext)
            val prev = prevDir(appContext)
            val ready = readyDir(appContext)

            val badVersion = sharedPrefs.getString(KEY_ACTIVE_VERSION, null)?.trim()
            val editor = sharedPrefs.edit().putInt(KEY_BOOT_ATTEMPTS, 0)

            if (!badVersion.isNullOrEmpty()) {
                editor.putString(KEY_FAILED_VERSION, badVersion)
                val pending = sharedPrefs.getString(KEY_PENDING_VERSION, null)?.trim()
                if (pending == badVersion) {
                    ready.deleteRecursively()
                    editor.remove(KEY_PENDING_VERSION).remove(KEY_PENDING_VERSION_CODE)
                }
            }

            active.deleteRecursively()

            var restoredVersion: String? = null
            if (File(prev, "index.html").isFile && File(prev, "_next").isDirectory && moveDir(prev, active)) {
                val prevVer = sharedPrefs.getString(KEY_PREV_VERSION, null)?.trim()
                val prevCode = sharedPrefs.getInt(KEY_PREV_VERSION_CODE, BuildConfig.VERSION_CODE)
                if (!prevVer.isNullOrEmpty()) {
                    editor.putString(KEY_ACTIVE_VERSION, prevVer)
                    editor.putInt(KEY_ACTIVE_VERSION_CODE, prevCode)
                    restoredVersion = prevVer
                } else {
                    editor.remove(KEY_ACTIVE_VERSION)
                    editor.remove(KEY_ACTIVE_VERSION_CODE)
                }
            } else {
                prev.deleteRecursively()
                editor.remove(KEY_ACTIVE_VERSION)
                editor.remove(KEY_ACTIVE_VERSION_CODE)
            }

            editor.remove(KEY_PREV_VERSION).remove(KEY_PREV_VERSION_CODE).commit()
            return restoredVersion to reason
        }
    }

    fun checkAndDownload(
        context: Context,
        manual: Boolean = false,
        onReady: (version: String) -> Unit,
        onStatus: (status: String, message: String, notify: Boolean) -> Unit
    ) {
        if (!isChecking.compareAndSet(false, true)) {
            onStatus("checking", "OTA check already in progress...", manual)
            return
        }

        val appContext = context.applicationContext
        ioScope.launch {
            try {
                onStatus("checking", "Checking Vercel OTA...", false)
                val cacheBustedUrl = "$VERSION_URL?t=${System.currentTimeMillis()}"
                val metaJson = fetchText(cacheBustedUrl, 10_000, 10_000)
                val parsed = JSONObject(metaJson)
                val remoteVersion = parsed.optString("version", "").trim()
                val remotePkgVersion = parsed.optString("pkgVersion", "").trim()
                val remoteVersionCode = parsed.optInt("versionCode", 0)
                val expectedSha256 = parsed.optString("sha256", "").trim().lowercase()
                val expectedSizeBytes = parsed.optLong("sizeBytes", -1L)
                val bundleUrl = parsed.optString("url", DEFAULT_BUNDLE_URL)
                    .trim()
                    .ifEmpty { DEFAULT_BUNDLE_URL }

                if (remoteVersion.isEmpty() || !bundleUrl.startsWith("https://")) {
                    onStatus("error", "Invalid OTA manifest from server.", manual)
                    return@launch
                }

                val sharedPrefs = prefs(appContext)
                val failedVersion = sharedPrefs.getString(KEY_FAILED_VERSION, null)?.trim()
                if (!failedVersion.isNullOrEmpty() && remoteVersion == failedVersion) {
                    onStatus("up-to-date", "Skipped blocked OTA bundle ($remoteVersion).", manual)
                    return@launch
                }

                val activeVersion = getActiveOtaVersion(appContext)
                val pendingVersion = getPendingOtaVersion(appContext)

                if (remoteVersion == activeVersion && hasActiveBundle(appContext)) {
                    onStatus("up-to-date", "Already on latest bundle ($remoteVersion).", manual)
                    return@launch
                }

                if (activeVersion == null &&
                    remoteVersionCode == BuildConfig.VERSION_CODE &&
                    (remotePkgVersion == BuildConfig.VERSION_NAME || remoteVersion == BuildConfig.VERSION_NAME)
                ) {
                    onStatus(
                        "up-to-date",
                        "Embedded APK (${BuildConfig.VERSION_NAME}) matches latest.",
                        manual
                    )
                    return@launch
                }

                if (remoteVersion == pendingVersion && hasReadyBundle(appContext)) {
                    onReady(remoteVersion)
                    onStatus("ready", "Update $remoteVersion ready to apply.", false)
                    return@launch
                }

                if (remoteVersionCode > 0 && remoteVersionCode < BuildConfig.VERSION_CODE) {
                    onStatus(
                        "up-to-date",
                        "Embedded APK (${BuildConfig.VERSION_NAME}) is current.",
                        manual
                    )
                    return@launch
                }

                onStatus("downloading", "Downloading OTA bundle $remoteVersion...", manual)

                val root = otaRoot(appContext)
                root.mkdirs()
                val zipFile = downloadZipFile(appContext)
                val staging = stagingDir(appContext)
                val ready = readyDir(appContext)

                zipFile.delete()
                downloadFile(bundleUrl, zipFile, 10_000, 20_000, remoteVersion)

                if (!zipFile.isFile || zipFile.length() == 0L) {
                    zipFile.delete()
                    onStatus("error", "Downloaded OTA archive was empty.", manual)
                    return@launch
                }

                if (expectedSizeBytes > 0L && zipFile.length() != expectedSizeBytes) {
                    val actualLen = zipFile.length()
                    zipFile.delete()
                    onStatus(
                        "error",
                        "OTA size mismatch (expected $expectedSizeBytes, got $actualLen).",
                        manual
                    )
                    return@launch
                }

                if (expectedSha256.isEmpty()) {
                    zipFile.delete()
                    onStatus("error", "OTA manifest missing sha256 digest.", manual)
                    return@launch
                }

                val actualSha256 = sha256Hex(zipFile)
                if (!actualSha256.equals(expectedSha256, ignoreCase = true)) {
                    zipFile.delete()
                    onStatus("error", "OTA sha256 verification failed.", manual)
                    return@launch
                }

                staging.deleteRecursively()
                staging.mkdirs()

                try {
                    unzipWithZipSlipCheck(zipFile, staging)
                    if (!File(staging, "index.html").isFile || !File(staging, "_next").isDirectory) {
                        throw IllegalStateException("OTA archive missing index.html or _next assets")
                    }

                    synchronized(otaLock) {
                        ready.deleteRecursively()
                        if (!moveDir(staging, ready) || !File(ready, "index.html").isFile) {
                            throw IllegalStateException("Failed to stage OTA directory")
                        }
                        val resolvedCode = if (remoteVersionCode > 0) remoteVersionCode else BuildConfig.VERSION_CODE
                        prefs(appContext)
                            .edit()
                            .putString(KEY_PENDING_VERSION, remoteVersion)
                            .putInt(KEY_PENDING_VERSION_CODE, resolvedCode)
                            .commit()
                    }
                } finally {
                    zipFile.delete()
                    staging.deleteRecursively()
                }

                onReady(remoteVersion)
                onStatus("ready", "Downloaded $remoteVersion. Tap Apply & Reload.", false)
            } catch (err: Exception) {
                val msg = err.message?.take(120) ?: "offline"
                onStatus("error", "OTA check failed ($msg).", manual)
            } finally {
                isChecking.set(false)
            }
        }
    }

    private fun fetchText(urlString: String, connectTimeoutMs: Int, readTimeoutMs: Int): String {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            useCaches = false
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("Pragma", "no-cache")
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code")
            }
            return conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadFile(
        urlString: String,
        destFile: File,
        connectTimeoutMs: Int,
        readTimeoutMs: Int,
        version: String
    ) {
        val sep = if (urlString.contains("?")) "&" else "?"
        val resolvedUrl = "$urlString${sep}v=${URLEncoder.encode(version, "UTF-8")}"
        val conn = (URL(resolvedUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            useCaches = false
            setRequestProperty("Cache-Control", "no-cache")
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code")
            }
            conn.inputStream.use { input ->
                FileOutputStream(destFile).use { output ->
                    input.copyTo(output, bufferSize = 16 * 1024)
                }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun sha256Hex(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(16 * 1024)
        FileInputStream(file).use { input ->
            while (true) {
                val read = input.read(buf)
                if (read <= 0) break
                digest.update(buf, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun unzipWithZipSlipCheck(zipFile: File, destDir: File) {
        val destCanonical = destDir.canonicalPath
        ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
            var entry = zis.nextEntry
            val buffer = ByteArray(16 * 1024)
            while (entry != null) {
                val outFile = File(destDir, entry.name)
                val outCanonical = outFile.canonicalPath
                if (outCanonical != destCanonical && !outCanonical.startsWith(destCanonical + File.separator)) {
                    throw SecurityException("Blocked zip-slip entry: ${entry.name}")
                }
                if (entry.isDirectory) {
                    outFile.mkdirs()
                } else {
                    outFile.parentFile?.mkdirs()
                    FileOutputStream(outFile).use { fos ->
                        while (true) {
                            val count = zis.read(buffer)
                            if (count <= 0) break
                            fos.write(buffer, 0, count)
                        }
                    }
                }
                zis.closeEntry()
                entry = zis.nextEntry
            }
        }
    }

    private fun moveDir(src: File, dst: File): Boolean {
        if (!src.exists()) return false
        if (src.renameTo(dst)) return true
        return try {
            src.copyRecursively(dst, overwrite = true)
            src.deleteRecursively()
            true
        } catch (_: Exception) {
            false
        }
    }
}
