# No JavaScript bridge or reflection-based game code is included.
# WebRTC JNI calls into Java through generated bindings.
-keep class org.webrtc.** { *; }
# WebRTC 150 also looks this up by its binary name during native initialization.
# Only keep the native entry points. setJniClassLoader references a Chromium-only
# generated adapter which the standalone WebRTC AAR does not ship.
-keep class org.jni_zero.JniZero {
    private static java.lang.Object[] init();
    private static void crashIfMultiplexingMisaligned(long, long);
}
# Trial B. Retain the existing Host video path without R8 rewrites.
# Keep resource shrinking and the rest of the app's optimizer enabled.
-keep class dev.wut.browser.host.** { *; }
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
