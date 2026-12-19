plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Local certificate trust exists only in explicitly opted-in disposable test builds.
// Release builds and ordinary debug APKs never include the fixture manifest, CA or keys.
val networkFixtures = providers.gradleProperty("wutNetworkFixtures").orNull == "true"
val networkFixtureOutput = layout.buildDirectory.dir("generated/networkFixtures")

android {
    namespace = "dev.wut.browser"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "dev.wut.browser"
        minSdk = 26
        targetSdk = 36
        versionCode = providers.gradleProperty("wutVersionCode").orNull?.toInt() ?: 38
        versionName = providers.gradleProperty("wutVersionName").orNull ?: "0.6.2"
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
            buildConfigField("boolean", "WUT_NETWORK_FIXTURES", networkFixtures.toString())
        }
        release {
            buildConfigField("boolean", "WUT_NETWORK_FIXTURES", "false")
            isMinifyEnabled = false
            // CI builds an unsigned release. Only the protected signing job has the key.
            if (!System.getenv("WUT_KEYSTORE_PATH").isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    buildFeatures { compose = true; buildConfig = true; aidl = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_21; targetCompatibility = JavaVersion.VERSION_21 }
    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
        // Extract on installation. Compressed per-ABI packages stay inside the existing updater budget.
        jniLibs.useLegacyPackaging = true
    }
    lint { abortOnError = true }
    sourceSets.getByName("main").java.srcDir(rootProject.file("native/android"))
    sourceSets.getByName("androidTest").kotlin.srcDir(rootProject.file("core/src/roomFixtures/kotlin"))
    // System picker tests require the separate chart fixture on a disposable API 35 emulator.
    if (providers.gradleProperty("wutProjectionTests").orNull == "true") {
        sourceSets.getByName("androidTest").kotlin.srcDir("src/projectionTest/java")
    }
    if (networkFixtures && providers.gradleProperty("wutStrictFixtures").orNull == "true") {
        sourceSets.getByName("androidTest").kotlin.srcDir("src/strictTest/java")
    }
    if (networkFixtures) {
        sourceSets.getByName("debug") {
            manifest.srcFile("src/networkFixtures/AndroidManifest.xml")
            assets.srcDir("src/networkFixtures/assets")
            res.srcDir("src/networkFixtures/res")
            res.srcDir(networkFixtureOutput.get().dir("debugRes").asFile)
        }
        sourceSets.getByName("androidTest").assets.srcDir(networkFixtureOutput.get().dir("testAssets").asFile)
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
    implementation("dev.rikka.shizuku:api:13.1.5")
    implementation("dev.rikka.shizuku:provider:13.1.5")
    implementation("org.mozilla.geckoview:geckoview:162.0.20261214154921")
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
    // Gecko also ships org.webrtc. Use matching prefixed Java and JNI binaries for native calls.
    implementation("io.github.webrtc-sdk:android-prefixed:150.7871.10")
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

// Opt-in browser integration. The simulated windows and pipe are debug test code only.
tasks.register<Exec>("sharedAppsBrowserTest") {
    group = "verification"
    description = "Test the built web receiver against the Android JVM host via local Miniflare"
    val host = tasks.named<Test>("testDebugUnitTest").get().classpath
    inputs.files(host)
    workingDir(rootDir)
    commandLine("node", "--test", "cloud/scan/shared-apps.mjs")
    doFirst { environment("CLASSPATH", host.asPath) }
}
