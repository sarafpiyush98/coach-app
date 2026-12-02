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
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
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

    fun hasActiveBundle(context: Context): Boolean =
        File(activeDir(context), "index.html").isFile

    fun hasReadyBundle(context: Context): Boolean =
        File(readyDir(context), "index.html").isFile

    fun getActiveOtaVersion(context: Context): String? {
        if (!hasActiveBundle(context)) return null
        val value = prefs(context).getString(KEY_ACTIVE_VERSION, null)?.trim()
        return if (value.isNullOrEmpty()) null else value
    }

    fun getPendingOtaVersion(context: Context): String? {
        if (!hasReadyBundle(context)) return null
        val value = prefs(context).getString(KEY_PENDING_VERSION, null)?.trim()
        return if (value.isNullOrEmpty()) null else value
    }

    fun resolveActiveFile(context: Context, relPath: String): File? {
        val root = activeDir(context)
        if (!File(root, "index.html").isFile) return null
        val cleanRel = relPath.trimStart('/')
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
            val storedActiveCode = sharedPrefs.getInt(KEY_ACTIVE_VERSION_CODE, 0)
            if (hasActiveBundle(appContext) && storedActiveCode > 0 && storedActiveCode < BuildConfig.VERSION_CODE) {
                active.deleteRecursively()
                sharedPrefs.edit()
                    .remove(KEY_ACTIVE_VERSION)
                    .remove(KEY_ACTIVE_VERSION_CODE)
                    .commit()
            }

            val ready = readyDir(appContext)
            if (!File(ready, "index.html").isFile || !File(ready, "_next").isDirectory) {
                return false
            }

            val prev = prevDir(appContext)
            prev.deleteRecursively()

            if (active.exists() && !moveDir(active, prev)) {
                prev.deleteRecursively()
                return false
            }

            if (!moveDir(ready, active) || !File(active, "index.html").isFile) {
                active.deleteRecursively()
                if (prev.exists()) {
                    moveDir(prev, active)
                }
                return false
            }

            prev.deleteRecursively()

            val pendingVersion = sharedPrefs.getString(KEY_PENDING_VERSION, null)?.trim()
            val pendingVersionCode = sharedPrefs.getInt(KEY_PENDING_VERSION_CODE, BuildConfig.VERSION_CODE)
            val editor = sharedPrefs.edit()
                .remove(KEY_PENDING_VERSION)
                .remove(KEY_PENDING_VERSION_CODE)
            if (!pendingVersion.isNullOrEmpty()) {
                editor.putString(KEY_ACTIVE_VERSION, pendingVersion)
                editor.putInt(KEY_ACTIVE_VERSION_CODE, pendingVersionCode)
            }
            editor.commit()
            return true
        }
    }

    fun checkAndDownload(
        context: Context,
        onReady: (version: String) -> Unit,
        onStatus: (status: String, message: String, notify: Boolean) -> Unit
    ) {
        if (!isChecking.compareAndSet(false, true)) {
            onStatus("checking", "OTA check already in progress...", false)
            return
        }

        val appContext = context.applicationContext
        ioScope.launch {
            try {
                onStatus("checking", "Checking Vercel OTA...", false)
                val metaJson = fetchText(VERSION_URL, 10_000, 10_000)
                val parsed = JSONObject(metaJson)
                val remoteVersion = parsed.optString("version", "").trim()
                val remoteVersionCode = parsed.optInt("versionCode", 0)
                val bundleUrl = parsed.optString("url", DEFAULT_BUNDLE_URL)
                    .trim()
                    .ifEmpty { DEFAULT_BUNDLE_URL }

                if (remoteVersion.isEmpty() || !bundleUrl.startsWith("https://")) {
                    onStatus("error", "Invalid OTA manifest from server.", false)
                    return@launch
                }

                val activeVersion = getActiveOtaVersion(appContext)
                val pendingVersion = getPendingOtaVersion(appContext)

                if (remoteVersion == activeVersion && hasActiveBundle(appContext)) {
                    onStatus("up-to-date", "Already on latest bundle ($remoteVersion).", false)
                    return@launch
                }

                if (remoteVersion == pendingVersion && hasReadyBundle(appContext)) {
                    onReady(remoteVersion)
                    onStatus("ready", "Update $remoteVersion ready to apply.", false)
                    return@launch
                }

                if (remoteVersionCode > 0 && remoteVersionCode < BuildConfig.VERSION_CODE) {
                    onStatus("up-to-date", "Embedded APK (${BuildConfig.VERSION_NAME}) is current.", false)
                    return@launch
                }

                onStatus("downloading", "Downloading OTA bundle $remoteVersion...", false)

                val root = otaRoot(appContext)
                root.mkdirs()
                val zipFile = downloadZipFile(appContext)
                val staging = stagingDir(appContext)
                val ready = readyDir(appContext)

                zipFile.delete()
                downloadFile(bundleUrl, zipFile, 10_000, 20_000, remoteVersion)

                if (!zipFile.isFile || zipFile.length() == 0L) {
                    zipFile.delete()
                    onStatus("error", "Downloaded OTA archive was empty.", false)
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
                onStatus("error", "OTA check failed ($msg).", false)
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
            instanceFollowRedirects = true
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("User-Agent", "Monarch-Android/${BuildConfig.VERSION_NAME}")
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
        remoteVersion: String = ""
    ) {
        val separator = if (urlString.contains("?")) "&" else "?"
        val resolvedUrl = if (remoteVersion.isNotEmpty()) {
            "$urlString${separator}v=${URLEncoder.encode(remoteVersion, "UTF-8")}"
        } else {
            urlString
        }
        val conn = (URL(resolvedUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            instanceFollowRedirects = true
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("User-Agent", "Monarch-Android/${BuildConfig.VERSION_NAME}")
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code")
            }
            destFile.parentFile?.mkdirs()
            BufferedInputStream(conn.inputStream).use { input ->
                FileOutputStream(destFile).use { output ->
                    val buffer = ByteArray(16_384)
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        output.write(buffer, 0, read)
                    }
                    output.flush()
                }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun unzipWithZipSlipCheck(zipFile: File, destDir: File) {
        val canonicalDestDir = destDir.canonicalPath
        val prefix = canonicalDestDir + File.separator
        ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
            val buffer = ByteArray(16_384)
            var entry = zis.nextEntry
            while (entry != null) {
                val entryName = entry.name
                val targetFile = File(destDir, entryName)
                val canonicalTarget = targetFile.canonicalPath
                if (canonicalTarget != canonicalDestDir && !canonicalTarget.startsWith(prefix)) {
                    throw SecurityException("Blocked Zip Slip entry: $entryName")
                }
                if (entry.isDirectory) {
                    targetFile.mkdirs()
                } else {
                    targetFile.parentFile?.mkdirs()
                    FileOutputStream(targetFile).use { fos ->
                        while (true) {
                            val count = zis.read(buffer)
                            if (count == -1) break
                            fos.write(buffer, 0, count)
                        }
                        fos.flush()
                    }
                }
                zis.closeEntry()
                entry = zis.nextEntry
            }
        }
    }

    private fun moveDir(src: File, dst: File): Boolean {
        if (!src.exists()) return false
        dst.parentFile?.mkdirs()
        if (src.renameTo(dst)) return true
        return try {
            src.copyRecursively(dst, overwrite = true) && src.deleteRecursively()
        } catch (_: Exception) {
            false
        }
    }
}
