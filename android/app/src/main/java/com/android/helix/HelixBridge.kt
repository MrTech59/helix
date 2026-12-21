package com.android.helix

import android.content.Context
import android.os.Build
import android.webkit.JavascriptInterface
import org.json.JSONObject
import java.io.IOException
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/**
 * JavaScript bridge exposed to the bundled Helix web UI as window.HelixAndroid.
 * WebView invokes @JavascriptInterface methods on its JavaBridge background thread,
 * so activity work is marshalled to the UI thread by MainActivity.
 */
class HelixBridge(
    private val activity: MainActivity,
    private val notifications: HelixNotifications,
) {
    private val prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    @JavascriptInterface
    fun getDeviceName(): String {
        val name = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
        return name.ifEmpty { "Android device" }
    }

    @JavascriptInterface
    fun getAppVersion(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun getLastServerUrl(): String = prefs.getString(KEY_LAST_SERVER_URL, "") ?: ""

    @JavascriptInterface
    fun rememberServerUrl(url: String) {
        val normalized = PairingUri.normalizeServerUrl(url) ?: return
        prefs.edit().putString(KEY_LAST_SERVER_URL, normalized).apply()
    }

    @JavascriptInterface
    fun scanPairingQr() {
        activity.launchQrScanner()
    }

    @JavascriptInterface
    fun getNotificationPermission(): String = notifications.permissionState()

    @JavascriptInterface
    fun requestNotificationPermission() {
        activity.requestNotificationPermission()
    }

    @JavascriptInterface
    fun showNotification(id: String, title: String, body: String, tag: String, silent: Boolean) {
        notifications.show(id, title, body, tag, silent)
    }

    @JavascriptInterface
    fun cancelNotification(id: String) {
        notifications.cancel(id)
    }

    @JavascriptInterface
    fun consumeOpenSession(): String = activity.consumePendingOpenSession()

    @JavascriptInterface
    fun configureBackgroundEvents(configJson: String?) {
        try {
            val config = HelixBackgroundConfig.fromJson(configJson)
            if (config == null) {
                HelixBackgroundConfig.clear(activity)
                HelixEventService.stop(activity)
                HelixNotifications(activity.applicationContext).cancelSessionNotifications()
                return
            }
            HelixBackgroundConfig.save(activity, config)
            HelixEventService.start(activity)
        } catch (_: Throwable) {
            // Background alerting is best-effort; never crash the WebView bridge.
        }
    }

    @JavascriptInterface
    fun saveBase64File(fileName: String, mimeType: String, base64Data: String): String {
        return try {
            val bytes = HelixFiles.decodeBase64(base64Data)
                ?: throw IllegalArgumentException("Invalid or oversized file data")
            val saved = HelixDownloads.save(activity, fileName, mimeType, bytes)
            saveResultJson(saved)
        } catch (t: Throwable) {
            failureJson(t.message ?: "Download failed")
        }
    }

    @JavascriptInterface
    fun saveDataUrlFile(fileName: String, dataUrl: String): String {
        return try {
            val decoded = HelixFiles.decodeDataUrl(dataUrl)
                ?: throw IllegalArgumentException("Invalid or oversized file data")
            val saved = HelixDownloads.save(activity, fileName, decoded.mimeType, decoded.bytes)
            activity.showToast(activity.getString(R.string.download_complete, saved.displayName))
            saveResultJson(saved)
        } catch (t: Throwable) {
            val message = t.message ?: "Download failed"
            activity.showToast(activity.getString(R.string.download_failed, message))
            failureJson(message)
        }
    }

    @JavascriptInterface
    fun openDownloadedFile(uri: String) {
        activity.openDownloadedFile(uri)
    }

    @JavascriptInterface
    fun openDownloads() {
        activity.openDownloadsFolder()
    }

    @JavascriptInterface
    fun setTheme(dark: Boolean, cssColor: String) {
        activity.applyWebTheme(dark, cssColor)
    }

    @JavascriptInterface
    fun probeServer(url: String?): String {
        val parsed = try {
            URL(url?.trim().orEmpty())
        } catch (_: Exception) {
            return probeFailure("invalid_url", "Invalid URL")
        }
        val scheme = parsed.protocol.lowercase()
        if ((scheme != "http" && scheme != "https") || parsed.host.isNullOrBlank()) {
            return probeFailure("invalid_url", "Server URL must start with http:// or https://")
        }
        val probeUrl = try {
            URL(parsed, "/api/health")
        } catch (error: IOException) {
            return probeFailure("invalid_url", error.message ?: "Invalid URL")
        }
        var connection: HttpURLConnection? = null
        return try {
            connection = (probeUrl.openConnection() as HttpURLConnection).apply {
                connectTimeout = 3000
                readTimeout = 3000
                requestMethod = "GET"
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json")
            }
            val status = connection.responseCode
            JSONObject().put("ok", true).put("status", status).toString()
        } catch (_: UnknownHostException) {
            probeFailure("unknown_host", "Host not found")
        } catch (_: SocketTimeoutException) {
            probeFailure("timeout", "Connection timed out")
        } catch (_: SSLException) {
            probeFailure("tls_error", "TLS handshake failed")
        } catch (_: ConnectException) {
            probeFailure("connection_refused", "Connection refused")
        } catch (error: IOException) {
            probeFailure("network_error", error.message ?: "Network error")
        } catch (error: IllegalArgumentException) {
            probeFailure("invalid_url", error.message ?: "Invalid URL")
        } finally {
            connection?.disconnect()
        }
    }

    private fun saveResultJson(saved: SavedDownload): String = JSONObject()
        .put("ok", true)
        .put("uri", saved.uri.toString())
        .put("name", saved.displayName)
        .put("size", saved.sizeBytes)
        .toString()

    private fun failureJson(message: String): String = JSONObject()
        .put("ok", false)
        .put("error", message)
        .toString()

    private fun probeFailure(reason: String, message: String): String = JSONObject()
        .put("ok", false)
        .put("reason", reason)
        .put("message", message)
        .toString()

    private companion object {
        const val PREFS_NAME = "helix_android_prefs"
        const val KEY_LAST_SERVER_URL = "last_server_url"
    }
}
