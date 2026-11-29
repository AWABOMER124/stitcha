import java.util.Base64
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import com.android.build.api.variant.LibraryAndroidComponentsExtension

plugins {
    id("com.android.application")
    // START: FlutterFire Configuration
    id("com.google.gms.google-services") apply false
    // END: FlutterFire Configuration
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val dartDefinitions = (project.findProperty("dart-defines") as? String).orEmpty()
    .split(",").filter { it.isNotBlank() }.map {
        String(Base64.getDecoder().decode(it), Charsets.UTF_8)
    }
val isBusinessBuild = dartDefinitions.contains("WASLA_BUSINESS=true")
if (!isBusinessBuild) apply(plugin = "com.google.gms.google-services")

// This locked plugin still declares API 33, while Flutter's AndroidX
// dependencies require API 34+. Configure its supported DSL lifecycle;
// retain its minSdk and targetSdk and keep AAR compatibility checks enabled.
rootProject.subprojects {
    if (name == "connectivity_plus") {
        plugins.withId("com.android.library") {
            extensions.getByType(LibraryAndroidComponentsExtension::class.java).finalizeDsl { library ->
                library.compileSdk = 36
            }
        }
    }
}

val mapsApiKey = providers.gradleProperty("MAPS_API_KEY")
    .orElse(providers.environmentVariable("MAPS_API_KEY"))
    .orNull
val isReleaseBuild = gradle.startParameter.taskNames.any {
    it.contains("release", ignoreCase = true)
}
if (isReleaseBuild && !isBusinessBuild && mapsApiKey.isNullOrBlank()) {
    throw GradleException(
        "MAPS_API_KEY is required for release builds. " +
            "Pass -PMAPS_API_KEY=... or set the MAPS_API_KEY environment variable.",
    )
}
if (isReleaseBuild && isBusinessBuild) {
    throw GradleException("Business release signing must be configured before public distribution. Internal debug builds are available.")
}

android {
    namespace = "com.example.wassalk_app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = if (isBusinessBuild) "shop.wassla.business" else "com.example.wassalk_app"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["MAPS_API_KEY"] = mapsApiKey.orEmpty()
        manifestPlaceholders["appDisplayName"] = if (isBusinessBuild) "وصلة للأعمال" else "WASLA"
        manifestPlaceholders["allowCleartext"] = if (isBusinessBuild && !isReleaseBuild) "true" else "false"
        manifestPlaceholders["allowBackup"] = if (isBusinessBuild) "false" else "true"
    }

    buildTypes {
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
