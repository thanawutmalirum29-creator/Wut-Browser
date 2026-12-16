pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        maven {
            url = uri("https://maven.mozilla.org/maven2/")
            content { includeGroup("org.mozilla.geckoview") }
        }
        google()
        mavenCentral()
        // Maven Central intermittently returned a missing QR decoder POM on CI.
        // Limit the official Google mirror to the reviewed ZXing release and its parent.
        maven {
            url = uri("https://maven-central.storage-download.googleapis.com/maven2/")
            content {
                includeVersion("com.google.zxing", "core", "3.5.3")
                includeVersion("com.google.zxing", "zxing-parent", "3.5.3")
            }
        }
    }
}
rootProject.name = "Wut-Browser"
include(":app", ":core")
