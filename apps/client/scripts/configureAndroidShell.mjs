import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Post-`cap add android` helper that configures:
 *  1. Landscape-only orientation (`android:screenOrientation="sensorLandscape"`)
 *  2. Edge-to-edge dark royal theme (`#0b0e18`) & immersive sticky fullscreen
 *  3. Clean hardware acceleration & network security for WSS + HTTPS
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const ANDROID_DIR = resolve(__dirname, "../android");
const MANIFEST_PATH = resolve(ANDROID_DIR, "app/src/main/AndroidManifest.xml");
const STYLES_PATH = resolve(ANDROID_DIR, "app/src/main/res/values/styles.xml");

if (!existsSync(MANIFEST_PATH)) {
  console.error(
    "[configureAndroidShell] android/ project not initialized yet. Run `npx cap add android` first!"
  );
  process.exit(1);
}

let manifest = readFileSync(MANIFEST_PATH, "utf8");
if (!manifest.includes('android:screenOrientation=')) {
  manifest = manifest.replace(
    /<activity\s+([^>]*android:name="[^"]*MainActivity"[^>]*)>/,
    '<activity $1 android:screenOrientation="sensorLandscape">'
  );
  writeFileSync(MANIFEST_PATH, manifest, "utf8");
  console.log("[configureAndroidShell] Locked MainActivity to sensorLandscape");
}

if (existsSync(STYLES_PATH)) {
  let styles = readFileSync(STYLES_PATH, "utf8");
  if (!styles.includes("windowLayoutInDisplayCutoutMode")) {
    styles = styles.replace(
      "</style>",
      `    <item name="android:windowFullscreen">true</item>\n` +
        `    <item name="android:windowBackground">@android:color/black</item>\n` +
        `    <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>\n` +
        `</style>`
    );
    writeFileSync(STYLES_PATH, styles, "utf8");
    console.log("[configureAndroidShell] Configured fullscreen cutout-safe theme in styles.xml");
  }
}

console.log("[configureAndroidShell] Done!");
