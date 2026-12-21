import java.io.File
import org.gradle.api.DefaultTask
import org.gradle.api.file.ConfigurableFileCollection
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.tasks.InputFiles
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.TaskAction

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val repoRoot = rootProject.projectDir.parentFile
val packageJsonFile = File(repoRoot, "package.json")
val helixVersion = Regex("\"version\"\\s*:\\s*\"([^\"]+)\"")
    .find(packageJsonFile.readText())
    ?.groupValues
    ?.get(1)
    ?: "0.1.0"

fun versionCodeFor(version: String): Int {
    val parts = version.split(".").mapNotNull { it.toIntOrNull() }
    val major = parts.getOrElse(0) { 0 }
    val minor = parts.getOrElse(1) { 0 }
    val patch = parts.getOrElse(2) { 0 }
    return major * 1_000_000 + minor * 1_000 + patch
}

android {
    namespace = "com.android.helix"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.android.helix"
        minSdk = 29
        targetSdk = 35
        versionName = helixVersion
        versionCode = versionCodeFor(helixVersion)
        vectorDrawables {
            useSupportLibrary = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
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

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests.all {
            it.useJUnit()
        }
    }
}

val isWindowsHost = System.getProperty("os.name").startsWith("Windows", ignoreCase = true)

val installWebDeps = tasks.register<Exec>("installWebDeps") {
    group = "helix"
    description = "Installs Helix web dependencies when node_modules is missing"
    workingDir = repoRoot
    onlyIf { !File(repoRoot, "node_modules").isDirectory }
    if (isWindowsHost) {
        commandLine("cmd", "/c", "npm ci")
    } else {
        commandLine("sh", "-c", "npm ci")
    }
}

val buildWebUi = tasks.register<Exec>("buildWebUi") {
    group = "helix"
    description = "Builds the Helix web UI into the repository dist directory"
    dependsOn(installWebDeps)
    workingDir = repoRoot

    listOf(
        "src",
        "public",
        "index.html",
        "package.json",
        "package-lock.json",
        "vite.config.ts",
        "tsconfig.json",
        "tsconfig.node.json",
        "tailwind.config.js",
        "postcss.config.js",
    ).forEach { relativePath ->
        val target = File(repoRoot, relativePath)
        if (target.isDirectory) {
            inputs.dir(target)
        } else if (target.isFile) {
            inputs.file(target)
        }
    }
    outputs.file(File(repoRoot, "dist/index.html"))

    if (isWindowsHost) {
        commandLine("cmd", "/c", "npm run build")
    } else {
        commandLine("sh", "-c", "npm run build")
    }
}

abstract class SyncWebAssetsTask : DefaultTask() {
    @get:InputFiles
    abstract val webDist: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun sync() {
        val root = outputDir.get().asFile
        root.deleteRecursively()
        val www = File(root, "www").apply { mkdirs() }
        webDist.files.forEach { entry ->
            if (entry.isDirectory) {
                entry.copyRecursively(www, overwrite = true)
            } else if (entry.isFile) {
                entry.copyTo(File(www, entry.name), overwrite = true)
            }
        }
    }
}

val syncWebAssets = tasks.register<SyncWebAssetsTask>("syncWebAssets") {
    group = "helix"
    description = "Copies the built web UI into Android's generated assets directory"
    dependsOn(buildWebUi)
    webDist.from(File(repoRoot, "dist"))
    outputDir.set(layout.buildDirectory.dir("generated/helixAssets"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(
            syncWebAssets,
            SyncWebAssetsTask::outputDir,
        )
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.camera:camera-core:1.4.2")
    implementation("androidx.camera:camera-camera2:1.4.2")
    implementation("androidx.camera:camera-lifecycle:1.4.2")
    implementation("androidx.camera:camera-view:1.4.2")
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
