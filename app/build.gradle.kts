plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Local certificate trust exists only in explicitly opted-in disposable test builds.
// Release builds and ordinary debug APKs never include the fixture manifest, CA or keys.
// Local measurement only. Never sign a reduced prototype as a production build.
val coreOnly = providers.gradleProperty("wutCoreOnly").orNull == "true"
val leanControl = providers.gradleProperty("wutLeanControl").orNull == "true"
val leanTrial = leanControl || coreOnly || providers.gradleProperty("wutLeanTrial").orNull == "true"
require(!leanTrial || System.getenv("WUT_KEYSTORE_PATH").isNullOrBlank())
val networkFixtures = providers.gradleProperty("wutNetworkFixtures").orNull == "true"
val streamingTrial = providers.gradleProperty("wutStreamingTrial").orNull == "true"
require(!leanTrial || (!streamingTrial && !networkFixtures))
require(!(leanControl && coreOnly))
require(!streamingTrial || !networkFixtures) { "The side-by-side trial cannot use test certificate trust" }
val networkFixtureOutput = layout.buildDirectory.dir("generated/networkFixtures")

android {
    namespace = "dev.wut.browser"
    compileSdk = 36
    defaultConfig {
        applicationId = "dev.wut.browser"
        minSdk = 26
        buildConfigField("boolean", "WUT_HOST_VIDEO", (!coreOnly).toString())
        buildConfigField("boolean", "WUT_LEAN_TRIAL", leanTrial.toString())
        if (leanTrial) applicationIdSuffix = ".leantrial"
        targetSdk = 36
        versionCode = providers.gradleProperty("wutVersionCode").orNull?.toInt() ?: 16
        versionName = providers.gradleProperty("wutVersionName").orNull ?: "0.4.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    // Keep instrumentation and older clients on the universal package.
    if (providers.gradleProperty("wutReleaseSlices").orNull == "true") {
        splits {
            abi {
                isEnable = true
                reset()
                include("arm64-v8a", "armeabi-v7a", "x86", "x86_64")
                isUniversalApk = true
            }
        }
    }
    signingConfigs {
        create("release") {
            val path = System.getenv("WUT_KEYSTORE_PATH")
            if (!path.isNullOrBlank()) {
                storeFile = file(path)
                storePassword = System.getenv("WUT_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("WUT_KEY_ALIAS")
                keyPassword = System.getenv("WUT_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        debug {
            isDebuggable = !streamingTrial
            if (streamingTrial) applicationIdSuffix = ".trial039"
            buildConfigField("boolean", "WUT_NETWORK_FIXTURES", networkFixtures.toString())
        }
        release {
            buildConfigField("boolean", "WUT_NETWORK_FIXTURES", "false")
            isMinifyEnabled = leanTrial && !leanControl
            isShrinkResources = leanTrial && !leanControl
            // CI builds an unsigned release. Only the protected signing job has the key.
            if (!System.getenv("WUT_KEYSTORE_PATH").isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_21; targetCompatibility = JavaVersion.VERSION_21 }
    kotlinOptions { jvmTarget = "21" }
    if (coreOnly) packaging.jniLibs.excludes += "**/libjingle_peerconnection_so.so"
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
    lint { abortOnError = true }
    sourceSets.getByName("main").java.srcDir(if (coreOnly) "src/leanTrial/java" else "src/bundled/java")
    if (leanTrial) listOf("debug", "release").forEach { variant ->
        sourceSets.getByName(variant) {
            res.srcDir("src/leanTrial/res")
            if (coreOnly) manifest.srcFile("src/leanTrial/AndroidManifest.xml")
        }
    }
    if (streamingTrial) sourceSets.getByName("debug").res.srcDir("src/streamingTrial/res")
    if (networkFixtures) {
        sourceSets.getByName("debug") {
            manifest.srcFile("src/networkFixtures/AndroidManifest.xml")
            res.srcDir("src/networkFixtures/res")
            res.srcDir(networkFixtureOutput.map { it.dir("debugRes") })
        }
        sourceSets.getByName("androidTest").assets.srcDir(networkFixtureOutput.map { it.dir("testAssets") })
    }
}

if (networkFixtures) {
    val generateNetworkFixturePki by tasks.registering(Exec::class) {
        description = "Generate short-lived loopback-only TLS fixtures for disposable Android tests"
        commandLine("python3", rootProject.file("scripts/generate-network-fixture-pki.py"), networkFixtureOutput.get().asFile)
        outputs.dir(networkFixtureOutput)
        // Re-check expiry on each invocation, while retaining the same CA across install-r.
        outputs.upToDateWhen { false }
    }
    tasks.configureEach {
        if (name == "preDebugBuild" || name == "preDebugAndroidTestBuild") dependsOn(generateNetworkFixturePki)
    }
}

dependencies {
    implementation(project(":core"))
    implementation(platform("androidx.compose:compose-bom:2025.10.01"))
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.fragment:fragment:1.8.9")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.4")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("io.github.webrtc-sdk:android:150.7871.10")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    implementation("androidx.browser:browser:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    debugImplementation("androidx.compose.ui:ui-tooling")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test:rules:1.7.0")
    androidTestImplementation("androidx.test:core-ktx:1.7.0")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    androidTestImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}
