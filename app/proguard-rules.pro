# No JavaScript bridge or reflection-based game code is included.
# WebRTC JNI calls into Java through generated bindings.
-keep class org.webrtc.** { *; }
# WebRTC 150 also looks this up by its binary name during native initialization.
-keep class org.jni_zero.JniZero { *; }
-keep class org.jni_zero.JniZero$* { *; }
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
