import java.util.Properties
plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

// the version follows the PC app's package.json, so the phone app and the PC app always carry the same number
val pkg = groovy.json.JsonSlurper().parse(rootProject.file("../package.json")) as Map<*, *>
val ver = pkg["version"] as String
val parts = ver.split(".").map { it.toInt() }

android {
    namespace = "com.sezekai.collectionsorter"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.sezekai.collectionsorter"
        minSdk = 26
        targetSdk = 34
        versionCode = parts[0] * 10000 + parts[1] * 100 + parts[2]
        versionName = ver
    }
    // release signing: the keystore comes from the repo secrets in CI (the same key every time, so updates install over each other)
    signingConfigs {
        create("release") {
            val ks = System.getenv("CS_KEYSTORE")
            if (ks != null && file(ks).exists()) {
                storeFile = file(ks); storePassword = System.getenv("CS_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("CS_KEY_ALIAS"); keyPassword = System.getenv("CS_KEY_PASSWORD") ?: System.getenv("CS_KEYSTORE_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (System.getenv("CS_KEYSTORE") != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core:1.13.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("com.google.zxing:core:3.5.3")
}
