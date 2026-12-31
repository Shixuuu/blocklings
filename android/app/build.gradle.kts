import java.util.Properties

plugins {
	id("com.android.application")
	id("org.jetbrains.kotlin.plugin.compose")
}

// The key an installed app is updated with lies outside the repository; without it a release is built unsigned.
val signing = Properties().apply {
	val file = File(System.getProperty("user.home"), ".config/pi-pocket/signing.properties")
	if (file.exists()) file.inputStream().use(::load)
}

android {
	namespace = "dev.pipocket"
	compileSdk {
		version = release(37) { minorApiLevel = 2 }
	}
	defaultConfig {
		applicationId = "dev.pipocket"
		minSdk = 30
		targetSdk = 36
		versionCode = 10
		versionName = "0.6.3"
		// The speech library is there for these phones alone, which is nearly all of them.
		ndk { abiFilters += "arm64-v8a" }
	}
	signingConfigs {
		if (signing.isNotEmpty()) create("own") {
			storeFile = File(signing.getProperty("file"))
			storePassword = signing.getProperty("password")
			keyAlias = signing.getProperty("alias")
			keyPassword = signing.getProperty("password")
		}
	}
	buildTypes {
		debug { applicationIdSuffix = ".debug" }
		release {
			isMinifyEnabled = true
			isShrinkResources = true
			proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "keep.pro")
			signingConfig = signingConfigs.findByName("own")
		}
	}
	buildFeatures {
		compose = true
		buildConfig = true
	}
	compileOptions {
		sourceCompatibility = JavaVersion.VERSION_17
		targetCompatibility = JavaVersion.VERSION_17
	}
	// Packed small in the file and unpacked as it is installed: 34 MB of library otherwise.
	packaging { jniLibs.useLegacyPackaging = true }
	lint { warningsAsErrors = false }
}

dependencies {
	implementation(platform("androidx.compose:compose-bom:2026.12.00"))
	implementation("androidx.compose.material3:material3")
	implementation("androidx.compose.ui:ui")
	implementation("androidx.activity:activity-compose:1.13.1")
	implementation("androidx.core:core-ktx:1.20.0")
	implementation("androidx.core:core-splashscreen:1.2.0")
	implementation("androidx.browser:browser:1.10.0")
	implementation("androidx.webkit:webkit:1.18.0")
	implementation("androidx.window:window:1.5.1")
	implementation("androidx.health.connect:connect-client:1.1.0")
	implementation("androidx.work:work-runtime:2.12.0")
	implementation("com.journeyapps:zxing-android-embedded:4.3.0")
	implementation("org.unifiedpush.android:connector:3.3.6")
	// Google's push service, spoken to by the app itself: no account of a developer's stands between.
	implementation("org.unifiedpush.android:embedded-fcm-distributor:3.1.0")
	testImplementation("junit:junit:4.13.2")
	testImplementation("org.json:json:20250517")
}
