// FutbolRadar mobil kabuğunun yapılandırmasını denetler: uygulama kimliği,
// canlı site adresi, çevrimdışı sayfa, ikonlar ve Android/iOS projeleri.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const exists = (rel) => fs.existsSync(path.join(root, rel));

const config = JSON.parse(fs.readFileSync(path.join(root, "capacitor.config.json"), "utf8"));
check(config.appId === "com.futbolradar.app", "appId com.futbolradar.app olmalı");
check(config.appName === "FutbolRadar", "appName FutbolRadar olmalı");

const url = new URL(config.server?.url ?? "about:blank");
check(url.protocol === "https:", "server.url https olmalı");
check(url.hostname === "futbolradar.com", "server.url futbolradar.com'u açmalı");
check(config.server?.cleartext === false, "cleartext kapalı olmalı");
check(Array.isArray(config.server?.allowNavigation) && config.server.allowNavigation.every((h) => /(^|\.)futbolradar\.com$/.test(h)),
  "allowNavigation yalnızca futbolradar.com alan adlarını içermeli");

const errorPath = config.server?.errorPath;
check(Boolean(errorPath) && exists(path.join(config.webDir, errorPath)), `Çevrimdışı sayfa ${config.webDir}/${errorPath} bulunmalı`);
check(exists(path.join(config.webDir, "index.html")), `${config.webDir}/index.html bulunmalı`);

for (const rel of [
  "assets/icon-only.png",
  "assets/icon-foreground.png",
  "assets/icon-background.png",
  "assets/splash.png",
  "android/app/src/main/AndroidManifest.xml",
  "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png",
  "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png",
]) check(exists(rel), `${rel} bulunmalı`);

const gradle = fs.readFileSync(path.join(root, "android/app/build.gradle"), "utf8");
check(/applicationId\s+"com\.futbolradar\.app"/.test(gradle), "Android applicationId com.futbolradar.app olmalı");
const pbx = fs.readFileSync(path.join(root, "ios/App/App.xcodeproj/project.pbxproj"), "utf8");
check(pbx.includes("PRODUCT_BUNDLE_IDENTIFIER = com.futbolradar.app;"), "iOS bundle kimliği com.futbolradar.app olmalı");

if (failures.length) {
  console.error("Mobil yapılandırma testi başarısız:\n- " + failures.join("\n- "));
  process.exit(1);
}
console.log("Mobil yapılandırma testi geçti (uygulama kimliği, canlı adres, çevrimdışı sayfa, ikonlar, Android/iOS projeleri).");
