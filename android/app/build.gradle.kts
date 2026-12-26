plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The catalogues and textures are the web app's own files, copied at build time so there is one source of truth
abstract class CopyWebAssets : DefaultTask() {
    @get:InputDirectory @get:PathSensitive(PathSensitivity.RELATIVE) abstract val source: DirectoryProperty
    @get:Input abstract val names: ListProperty<String>
    @get:OutputDirectory abstract val output: DirectoryProperty
    @get:javax.inject.Inject abstract val fs: FileSystemOperations
    @TaskAction fun run() { fs.sync { from(source) { include(names.get()) }; into(output) } }
}
val copyWebAssets = tasks.register<CopyWebAssets>("copyWebAssets") {
    source = rootProject.layout.projectDirectory.dir("../public")
    names = listOf("data/*") + listOf(
        "milkyway_4k", "moon_4k", "mercury_lo", "venus_lo", "mars_lo", "jupiter_lo", "saturn_lo", "uranus_lo", "neptune_lo",
    ).map { "tex/$it.webp" } + "tex/saturn_ring.png"
}

android {
    namespace = "com.oazy.astra"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.oazy.astra"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "1.1"
    }
    // The release key lives outside the repository: see android/README.md
    val keystore = providers.environmentVariable("ASTRA_KEYSTORE").orNull
    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = providers.environmentVariable("ASTRA_KEYSTORE_PASSWORD").get()
            keyAlias = "astra"
            keyPassword = storePassword
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { compose = true }
    androidResources { noCompress += listOf("bin", "webp") }
    dependenciesInfo { includeInApk = false }
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }
androidComponents { onVariants { it.sources.assets?.addGeneratedSourceDirectory(copyWebAssets, CopyWebAssets::output) } }

dependencies {
    implementation(project(":core"))
    implementation(platform("androidx.compose:compose-bom:2025.12.00"))
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.12.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.10.0")
}
