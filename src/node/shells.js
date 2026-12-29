/** The small programs and files that wrap an exported game for each kind of device. */
export const xml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Any text as the inside of a C# or Java string. */
const literal = (s) => Array.from({ length: s.length }, (_, i) => (/[\w .-]/.test(s[i]) ? s[i] : `\\u${s.charCodeAt(i).toString(16).padStart(4, '0')}`)).join('');

/** Installed web apps keep working without a connection. A new version replaces the old one the next time the game opens. */
export const worker = ({ id, version }) => `const MINE = ${JSON.stringify(`runback:${id}:`)}, CACHE = MINE + ${JSON.stringify(version)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'].map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith(MINE) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
`;
export const manifest = ({ name, id, wide, back }) => `${JSON.stringify({
  id, name, short_name: name.slice(0, 12), start_url: '.', scope: '.', display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: wide ? 'landscape' : 'portrait', background_color: back, theme_color: back, categories: ['games'],
  icons: [192, 512].flatMap((n) => ['any', 'maskable'].map((purpose) => ({ src: `icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose }))),
}, null, 2)}\n`;

/**
 * A Windows program that holds the game and shows it in a window of the
 * browser every Windows has, with its own profile. Arguments go on to the
 * browser. Written for C# 5, whose compiler is part of Windows.
 */
export const windows = ({ name, id, size }) => `using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;
[assembly: AssemblyTitle("${literal(name)}")]
[assembly: AssemblyProduct("${literal(name)}")]
[assembly: AssemblyVersion("1.0.0.0")]
static class Game {
  [STAThread]
  static int Main(string[] args) {
    try {
      string home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Runback games", "${literal(id)}"), page = Path.Combine(home, "index.html");
      Directory.CreateDirectory(home);
      byte[] game = Unpack();
      if (!Same(page, game)) File.WriteAllBytes(page, game);
      string browser = Find("msedge.exe") ?? Find("chrome.exe");
      if (browser == null) { Process.Start(page); return 0; }
      StringBuilder line = new StringBuilder("--app=" + Quote(new Uri(page).AbsoluteUri) + " --user-data-dir=" + Quote(Path.Combine(home, "profile")) + " --window-size=${size[0]},${size[1]} --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required");
      foreach (string a in args) line.Append(" " + Quote(a));
      ProcessStartInfo start = new ProcessStartInfo(browser, line.ToString());
      start.UseShellExecute = false;
      Process.Start(start);
      return 0;
    } catch (Exception e) {
      MessageBox.Show("The game could not start.\\n\\n" + e.Message, "${literal(name)}", MessageBoxButtons.OK, MessageBoxIcon.Error);
      return 1;
    }
  }
  static byte[] Unpack() {
    using (Stream packed = Assembly.GetExecutingAssembly().GetManifestResourceStream("game"))
    using (GZipStream zip = new GZipStream(packed, CompressionMode.Decompress))
    using (MemoryStream all = new MemoryStream()) { zip.CopyTo(all); return all.ToArray(); }
  }
  static bool Same(string file, byte[] data) {
    if (!File.Exists(file)) return false;
    byte[] old = File.ReadAllBytes(file);
    if (old.Length != data.Length) return false;
    for (int i = 0; i < old.Length; i++) if (old[i] != data[i]) return false;
    return true;
  }
  static string Find(string exe) {
    foreach (RegistryKey root in new RegistryKey[] { Registry.CurrentUser, Registry.LocalMachine })
      using (RegistryKey key = root.OpenSubKey("SOFTWARE\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\App Paths\\\\" + exe)) {
        string at = key == null ? null : key.GetValue("") as string;
        if (at != null && File.Exists(at.Trim('"'))) return at.Trim('"');
      }
    return null;
  }
  static string Quote(string s) { return "\\"" + s.Replace("\\"", "\\\\\\"") + "\\""; }
}
`;

/** Turns a path into a file address, for the two scripts below. */
const ADDRESS = `address() { printf 'file://%s' "$(printf %s "$1" | sed 's/%/%25/g; s/ /%20/g; s/#/%23/g; s/?/%3F/g')"; }`;
const FLAGS = ({ size }) => `--window-size=${size[0]},${size[1]} --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required`;
export const macRun = (g) => `#!/bin/sh
# Opens the game in a window of an installed browser, or as a page in the default one.
${ADDRESS}
page="$(cd "$(dirname "$0")/../Resources" && pwd)/index.html"
home="$HOME/Library/Application Support/Runback games/${g.id}"
mkdir -p "$home"
for app in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium"; do
  for at in "/Applications" "$HOME/Applications"; do
    if [ -x "$at/$app.app/Contents/MacOS/$app" ]; then exec "$at/$app.app/Contents/MacOS/$app" --app="$(address "$page")" --user-data-dir="$home/profile" ${FLAGS(g)} "$@"; fi
  done
done
exec open "$page"
`;
export const macInfo = ({ name, id }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries({ CFBundleName: name, CFBundleDisplayName: name, CFBundleIdentifier: id, CFBundleExecutable: 'run', CFBundleIconFile: 'icon', CFBundlePackageType: 'APPL', CFBundleShortVersionString: '1.0', CFBundleVersion: '1', LSApplicationCategoryType: 'public.app-category.games' }).map(([k, v]) => `  <key>${k}</key><string>${xml(v)}</string>`).join('\n')}
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
`;
export const linuxRun = (g) => `#!/bin/sh
# Opens the game in a window of an installed browser, or as a page in the default one.
${ADDRESS}
page="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)/index.html"
for app in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge microsoft-edge-stable brave-browser brave; do
  at="$(command -v "$app")" || continue
  # Browsers from snap packages may not write to hidden folders.
  case "$at" in
    */snap/bin/*) home="$HOME/snap/$app/common/runback-games/${g.id}" ;;
    *) home="\${XDG_DATA_HOME:-$HOME/.local/share}/runback-games/${g.id}" ;;
  esac
  mkdir -p "$home"
  exec "$at" --app="$(address "$page")" --user-data-dir="$home/profile" ${FLAGS(g)} "$@"
done
exec xdg-open "$page"
`;

/** An Android Studio project around the system's web view, without any library. */
export const android = ({ name, id, wide, online }) => ({
  'settings.gradle': `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = "game"
include ':app'
`,
  'build.gradle': "plugins { id 'com.android.application' version '8.7.3' apply false }\n",
  'gradle/wrapper/gradle-wrapper.properties': 'distributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\n',
  'app/build.gradle': `plugins { id 'com.android.application' }
android {
  namespace '${id}'
  compileSdk 35
  defaultConfig { applicationId '${id}'; minSdk 26; targetSdk 35; versionCode 1; versionName '1.0' }
  compileOptions { sourceCompatibility JavaVersion.VERSION_17; targetCompatibility JavaVersion.VERSION_17 }
}
`,
  'app/src/main/AndroidManifest.xml': `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
${online ? '  <uses-permission android:name="android.permission.INTERNET" />\n' : ''}  <uses-feature android:glEsVersion="0x00030000" android:required="true" />
  <application android:label="@string/app_name" android:icon="@mipmap/icon" android:theme="@android:style/Theme.Material.NoActionBar.Fullscreen" android:appCategory="game">
    <activity android:name=".MainActivity" android:exported="true" android:screenOrientation="${wide ? 'sensorLandscape' : 'sensorPortrait'}" android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboard|keyboardHidden|navigation|uiMode">
      <intent-filter><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent-filter>
    </activity>
  </application>
</manifest>
`,
  'app/src/main/res/values/strings.xml': `<?xml version="1.0" encoding="utf-8"?>\n<resources><string name="app_name">"${literal(name)}"</string></resources>\n`,
  [`app/src/main/java/${id.replaceAll('.', '/')}/MainActivity.java`]: `package ${id};

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

/** Shows the game, which is one page inside the app, on the whole screen. */
public class MainActivity extends Activity {
  private WebView view;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    view = new WebView(this);
    WebSettings s = view.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    setContentView(view);
    view.loadUrl("file:///android_asset/index.html");
  }
  @Override public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused) view.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
  }
  @Override protected void onPause() { view.onPause(); super.onPause(); }
  @Override protected void onResume() { super.onResume(); view.onResume(); }
  @Override protected void onDestroy() { view.destroy(); super.onDestroy(); }
}
`,
});
