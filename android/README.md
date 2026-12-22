# Helix for Android

A native Android client for Helix. The app bundles the Helix web UI in a hardened WebView and adds native Android integrations for pairing, notifications, QR scanning, file uploads/downloads, and system chrome. Agents and workspaces stay on your `helix-server` machine (desktop, Linux box, or remote worker); the phone is the control surface.

## Requirements

- Android 10+ (API 29), target/compile SDK 35
- JDK 17+
- Android SDK with platform 35 and build-tools 35.0.0
- Node.js 20+ and npm
- `helix-server` running somewhere reachable from the phone (LAN, Tailscale, etc.)

## Build

From the repository root:

```bash
npm ci
npm run build
cd android
./gradlew testDebugUnitTest assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

Gradle automatically rebuilds the web UI and copies `dist/` into generated Android assets before packaging (`buildWebUi` and `syncWebAssets` tasks), and runs `npm ci` when `node_modules` is missing. A prebuilt `dist/` is not committed.

On Windows use `gradlew.bat`; set `JAVA_HOME` to a JDK 17+ installation (Android Studio's bundled JBR works).

Release builds enable R8 minification and resource shrinking:

```bash
./gradlew assembleRelease
```

Release signing is intentionally not configured in the repository; configure your own signing key before distributing.

## Pairing

There are three ways to connect the app to a `helix-server`:

1. **Scan QR code** — tap *Scan QR Code* on the pairing screen and point the camera at the QR code printed by `helix-server` (or the pairing URL from `helix-server pair`). The app extracts the server URL and pairing code automatically.
2. **Manual entry** — enter the server URL (for example `http://192.168.1.10:7878` or `https://my-box.ts.net`) and the pairing code from `helix-server pair`. An optional fallback URL can be saved at the same time.
3. **Deep link** — open a `helix://pair` link:

   ```bash
   adb shell am start -a android.intent.action.VIEW \
     -d "helix://pair?url=http%3A%2F%2F192.168.1.10%3A7878&code=ABCD-1234"
   ```

   `url` is optional; without it the app fills in the pairing code and keeps the previously used server URL.

Once paired, additional servers can be added or removed under **Settings → Backends & Paired Devices**. Plain HTTP is permitted because Helix servers typically run on a LAN or private Tailscale network; HTTPS servers use the system trust store.

## Server addresses & automatic failover

Each remote server can store a primary URL and an optional backup URL (for example a local LAN address plus `https://box.tailnet.ts.net`). Under **Settings → Backends & Paired Devices**:

- **Test connection** probes both addresses and switches to the reachable one.
- **Edit addresses** opens a modal to change, swap, or test the primary/backup URLs.
- **Use backup** manually switches to the backup address.

HTTP RPC calls, attachment uploads/downloads, and WebSocket reconnects automatically retry on the backup address and persist the working address as active when a request fails. The background event service uses both URLs as well.

## Native integrations

- **WebView shell** — serves the bundled web UI through `WebViewAssetLoader` at `https://appassets.androidplatform.net/`, giving the existing mobile UI a secure origin with persistent `localStorage`, WebSockets, mixed-content access to HTTP Helix servers, and no network dependency for the app shell itself.
- **Edge-to-edge layout and theme sync** — system bar/IME insets are applied natively; the bundled script mirrors the active Helix theme color and status-bar icon polarity to the Android window.
- **QR scanner** — CameraX + ZXing decode pairing QR codes on-device without Google Play Services; camera permission is requested only when scanning.
- **Background notifications** — a foreground service (`HelixEventService`, type `remoteMessaging`) maintains `/api/events` over WebSocket while the app is backgrounded/killed, with exponential reconnect and primary/backup URL fallback. It posts native notifications for permission requests, finished/failed runs, and teamwork completions; completion notifications read "{Chat name} response finished after {time taken}." Permission notifications include **Allow**, **Deny**, and **Open** actions; Allow/Deny call `/api/rpc/respond_permission` directly, and tapping/Open launches the exact session (including cold starts via `HelixAndroid.consumeOpenSession()`). WebView notifications are suppressed while backgrounded to avoid duplicates. Android 13+ prompts for `POST_NOTIFICATIONS` from Settings.
- **Downloads** — workspace file downloads and `<a download>` blob/data links are saved to the public Downloads folder through MediaStore and can be opened or revealed from the download tray. The UI also shows a native toast for generic blob/data downloads.
- **File uploads** — `<input type="file">` opens the Android document picker, including multi-select when requested by the web UI.
- **Back navigation** — the system back gesture closes open modals, the mobile sidebar, and full-screen side panels before exiting the app.
- **External links** — links to non-app URLs open in the system browser/handler; links back to the app origin stay inside the WebView.

## Project layout

```
android/
  app/src/main/java/com/android/helix/
    MainActivity.kt          WebView host, insets, back handling, deep links, permissions
    HelixWebView pieces       WebViewClient / WebChromeClient are inner classes in MainActivity
    HelixAssetHandler.kt     Serves assets/www via WebViewAssetLoader
    HelixAssets.kt           Pure asset path/mime mapping and origin checks
    HelixBridge.kt           window.HelixAndroid JavaScript bridge
    HelixBackgroundConfig.kt Native copy of active remote backend URLs/token
    HelixEventParser.kt      Pure parsers for notification/event payloads
    HelixEventService.kt     Foreground WebSocket service + notification actions
    PairingUri.kt            Pairing URL/QR/deep-link parser
    QrScannerActivity.kt     CameraX QR scanner activity
    QrCodeAnalyzer.kt        CameraX analyzer feeding QrFrameDecoder
    QrFrameDecoder.kt        Pure Y-plane QR decoder with fast/robust tiers
    HelixNotifications.kt    Notification channel and session alerts
    HelixDownloads.kt        MediaStore Downloads writer
    HelixFiles.kt            File name sanitization and data-URL/base64 decoding
    ThemeColorParser.kt      CSS color parsing for system bar sync
  app/src/main/assets/helix-android.js   Injected theme sync, download interception, back helper
  app/src/test/java/...      JVM unit tests for pure logic
```

## Tests

```bash
cd android
./gradlew testDebugUnitTest
```

Frontend tests covering the Android bridge helpers, notifications, downloads, pairing flow, dual-URL failover, open-session events, and PWA behavior run with the repository's `npm test`.
