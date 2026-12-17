plugins { id("org.jetbrains.kotlin.jvm") }
kotlin {
    jvmToolchain(21)
    sourceSets.test { kotlin.srcDir("src/roomFixtures/kotlin") }
}
dependencies { testImplementation("junit:junit:4.13.2") }
