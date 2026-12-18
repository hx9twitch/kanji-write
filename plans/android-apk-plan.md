# Phased Plan: Turning Kotonoha into a Sideloadable Android APK

Target: Standalone Android APK for personal sideloading on a phone (no Play Store / `.aab` submission), wrapping the React + Vite application via **Capacitor**.

---

## Phase 1: Decouple Persistence from the Node Server
Currently, `src/App.tsx` reads and writes SRS state, study queues, session summaries, and preferences through Express `/api/*` endpoints backed by Node's `node:sqlite` (`server.ts` + `server/db.ts`). An APK runs only the compiled static `dist/` bundle inside an Android WebView with no Node server.

- **Extract a storage adapter** (e.g., `src/utils/storageClient.ts`) exposing a single async interface for `loadState`, `saveSession`, `savePreferences`, `importState`, and `resetState`.
- **Implement an on-device storage backend** for native/APK builds:
  - Either **IndexedDB** (zero extra native plugin setup, handles large JSON payloads cleanly) or **`@capacitor-community/sqlite`** (reusing the same relational schema as `server/db.ts`).
  - Keep the existing `/api/*` client when running in desktop browser/server mode (`!Capacitor.isNativePlatform()`).
- **Support portable backups** (`@capacitor/filesystem` + `@capacitor/share`, plus standard file import/export) so SRS data can move easily between desktop and phone.

---

## Phase 2: Offline Assets & WebView Compatibility
`src/data/` (~9.9 MB) is already bundled into Vite's `dist/`, so kanji, vocabulary, sentences, and KanjiVG stroke data work completely offline.

- **Bundle fonts locally:** Replace/supplement the Google Fonts CDN links in `index.html` (`Shippori Mincho`, `Plus Jakarta Sans`, `IBM Plex Mono`) with self-hosted `.woff2` files (or `@fontsource/*`) inside `dist/` so vertical serif typography renders cleanly offline.
- **Audit WebView viewport & startup performance:**
  - Replace fixed `h-screen` wrappers with `h-dvh` and safe-area insets (`env(safe-area-inset-top/bottom)`) so Android status and gesture navigation bars don't clip the header or Reveal / Correct / Incorrect footer.
  - Benchmark initial JSON parsing/indexing speed (`datasetBuilder.ts`) on mobile WebView and lazy-load heavy analytics/KanjiVG modules if startup lags.

---

## Phase 3: Phone-Friendly Layout & Navigation
The current UI targets 1080p desktop viewports (3-column study stage in `src/App.tsx`, fixed sidebars in `LearningSelectScreen` and `DictionaryScreen`, multi-column analytics tables).

- **Responsive study stage:** Adapt the 3-column flashcard grid for narrow portrait screens (compact/collapsible top metadata, sentence vertical columns sized for phone height, comfortable one-handed touch buttons in the footer).
- **Responsive secondary screens:** Convert fixed `200px–276px` sidebars in `DictionaryScreen` and `LearningSelectScreen` into slide-over drawers or stacked panels on narrow screens, and make analytics tables horizontally scrollable or card-based.
- **Android hardware Back button:** Hook `@capacitor/app`'s `backButton` listener to navigate back cleanly between views (`dictionary` / `analytics` / `summaries` / `learning_select` -> study stage) instead of exiting the app immediately.

---

## Phase 4: Capacitor Shell & Android Project Setup
*(Requires Android SDK / Android Studio locally, or a GitHub Actions workflow)*

- Install `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/app`, and `@capacitor/status-bar` (plus `@capacitor-community/sqlite` / `@capacitor/filesystem` / `@capacitor/share` if chosen in Phase 1).
- Create `capacitor.config.ts` (`webDir: 'dist'`, `appId`, `appName: 'Kotonoha'`), build `dist/` via `npm run build`, and generate the Android project with `npx cap add android && npx cap sync android`.
- Configure `android/app/src/main/res/` app icons, splash/status bar styling, and preferred orientation settings.

---

## Phase 5: Signing & Building the Sideloadable APK
For sideloading (no Play Store), generate a **signed release APK** rather than a Play Store `.aab` or an unsigned debug APK:

- **Create one personal release keystore** (`keytool -genkeypair ...`) and keep it backed up. Signing every future APK with the same key allows installing updates directly over the existing app (`adb install -r`) **without wiping your saved SRS progress**.
- **Build the APK** via Android Studio (*Build → Generate Signed APK*) or CLI (`cd android && ./gradlew assembleRelease`), producing `android/app/build/outputs/apk/release/app-release.apk`.
- *(Optional)* Automate builds with a **GitHub Actions** workflow (`npm run build && npx cap sync android && ./gradlew assembleRelease`) to produce downloadable `.apk` build artifacts without needing Android Studio installed locally.
- **Sideload to phone** via USB (`adb install -r app-release.apk`) or by transferring the `.apk` to phone storage and enabling *Install unknown apps*.
