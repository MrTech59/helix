# Keep methods exposed to the bundled web UI through WebView's JavaScript bridge.
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.android.helix.HelixBridge { *; }
