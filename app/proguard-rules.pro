# No JavaScript bridge or reflection-based game code is included.
# WebRTC JNI calls into Java through generated bindings.
-keep class org.webrtc.** { *; }
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
