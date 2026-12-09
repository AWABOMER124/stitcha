import java.util.Base64
import java.net.URI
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
val businessUploadStore = providers.environmentVariable("WASLA_BUSINESS_STORE_FILE").orNull?.let { file(it) }
val businessStorePassword = providers.environmentVariable("WASLA_BUSINESS_STORE_PASSWORD").orNull
val businessKeyAlias = providers.environmentVariable("WASLA_BUSINESS_KEY_ALIAS").orNull
val businessKeyPassword = providers.environmentVariable("WASLA_BUSINESS_KEY_PASSWORD").orNull
val businessSigningReady = businessUploadStore?.isFile == true &&
    !businessStorePassword.isNullOrBlank() && !businessKeyAlias.isNullOrBlank() && !businessKeyPassword.isNullOrBlank()
// An explicitly marked unsigned candidate is signed only on the owner's host.
// Normal Play builds still fail closed without their upload signing configuration.
val businessUnsignedCandidate = providers.environmentVariable("WASLA_BUSINESS_UNSIGNED_CANDIDATE").orNull == "true"
if (businessUnsignedCandidate && listOf(businessUploadStore, businessStorePassword, businessKeyAlias, businessKeyPassword).any { it != null }) {
    throw GradleException("Unsigned candidate builds must never receive private signing material.")
}
fun validateBusinessRelease() {
    val apiBase = dartDefinitions.firstOrNull { it.startsWith("BUSINESS_API_BASE_URL=") }?.substringAfter("=")
    val api = runCatching { URI(apiBase.orEmpty()) }.getOrNull()
    if (api == null || api.scheme != "https" || api.host.isNullOrBlank() || api.userInfo != null || api.query != null || api.fragment != null || api.path != "/api/business/") {
        throw GradleException("Business Play releases require an explicit trusted HTTPS BUSINESS_API_BASE_URL ending in /api/business/.")
    }
    if (!businessSigningReady && !businessUnsignedCandidate) throw GradleException("Business Play releases require the private WASLA_BUSINESS upload keystore and signing environment variables. Debug signing is never used for business release.")
}
if (isReleaseBuild && isBusinessBuild) validateBusinessRelease()
tasks.configureEach {
    if (isBusinessBuild && name == "preReleaseBuild") doFirst { validateBusinessRelease() }
}

android {
    namespace = "com.example.wassalk_app"
    compileSdk = if (isBusinessBuild) 36 else flutter.compileSdkVersion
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
        targetSdk = if (isBusinessBuild) 36 else flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["MAPS_API_KEY"] = mapsApiKey.orEmpty()
        manifestPlaceholders["appDisplayName"] = if (isBusinessBuild) "وصلة للأعمال" else "WASLA"
        manifestPlaceholders["appIcon"] = if (isBusinessBuild) "@drawable/wasla_business_icon" else "@mipmap/ic_launcher"
        manifestPlaceholders["allowCleartext"] = "false"
        manifestPlaceholders["allowBackup"] = if (isBusinessBuild) "false" else "true"
        // Business push has no independent Firebase configuration yet.
        manifestPlaceholders["firebaseAutoInit"] = if (isBusinessBuild) "false" else "true"
    }

    signingConfigs {
        if (isBusinessBuild && businessSigningReady) create("businessUpload") {
            storeFile = businessUploadStore
            storePassword = businessStorePassword
            keyAlias = businessKeyAlias
            keyPassword = businessKeyPassword
        }
    }
    buildTypes {
        debug {
            manifestPlaceholders["allowCleartext"] = if (isBusinessBuild) "true" else "false"
        }
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = if (isBusinessBuild) {
                if (businessSigningReady) signingConfigs.getByName("businessUpload") else null
            } else signingConfigs.getByName("debug")
            manifestPlaceholders["allowCleartext"] = "false"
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
