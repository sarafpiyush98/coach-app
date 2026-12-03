import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.piyush.monarch"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.piyush.monarch"
        minSdk = 26
        targetSdk = 35
        versionCode = 30603
        versionName = "3.6.3"
    }

    androidResources {
        // Default AAPT ignoreAssetsPattern contains "<dir>_*" and "!*~",
        // which silently strips Next.js's entire "assets/www/_next/" tree.
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:!CVS:!thumbs.db:!picasa.ini"
    }

    buildFeatures {
        buildConfig = true
    }

    val releaseStorePath = System.getenv("MONARCH_KEYSTORE_PATH")?.trim().orEmpty()
    val releaseStorePassword = System.getenv("MONARCH_KEYSTORE_PASSWORD")?.trim().orEmpty()
    val releaseKeyAlias = System.getenv("MONARCH_KEY_ALIAS")?.trim().orEmpty()
    val releaseKeyPassword = System.getenv("MONARCH_KEY_PASSWORD")?.trim().orEmpty()
    val hasReleaseSigning =
        releaseStorePath.isNotEmpty() &&
            File(releaseStorePath).isFile &&
            releaseStorePassword.isNotEmpty() &&
            releaseKeyAlias.isNotEmpty() &&
            releaseKeyPassword.isNotEmpty()

    if (hasReleaseSigning) {
        signingConfigs {
            create("release") {
                storeFile = File(releaseStorePath)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.health.connect:connect-client:1.1.0-beta01")
}
