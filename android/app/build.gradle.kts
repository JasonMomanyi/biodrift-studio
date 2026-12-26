import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) {
        file.inputStream().use { load(it) }
    }
}
val presageApiKey = (localProps.getProperty("PRESAGE_API_KEY") ?: System.getenv("PRESAGE_API_KEY") ?: "")
    .replace("\\", "\\\\")
    .replace("\"", "\\\"")

val relKeystorePath = System.getenv("KEYSTORE_PATH") ?: ""
val relStorePass = System.getenv("KEYSTORE_PASSWORD") ?: ""
val relKeyAlias = System.getenv("KEY_ALIAS") ?: ""
val relKeyPass = System.getenv("KEY_PASSWORD") ?: ""
val hasReleaseSigning = relKeystorePath.isNotBlank() &&
    relStorePass.isNotBlank() &&
    relKeyAlias.isNotBlank() &&
    relKeyPass.isNotBlank() &&
    file(relKeystorePath).exists()

android {
    namespace = "com.jason.biodrift"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.jason.biodrift"
        minSdk = 28
        targetSdk = 36
        versionCode = 3
        versionName = "1.0.2"
        buildConfigField("String", "PRESAGE_API_KEY", "\"$presageApiKey\"")
        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(relKeystorePath)
                storePassword = relStorePass
                keyAlias = relKeyAlias
                keyPassword = relKeyPass
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }

    buildFeatures {
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.18.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.10.0")
    implementation("androidx.camera:camera-view:1.6.0")
    implementation("com.presagetech:smartspectra:3.5.0")
}
