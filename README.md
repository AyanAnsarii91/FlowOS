## What This Is

FlowOS is an open-source Android counterpart to desktop computer-use benchmarks like OpenAI's Skydive and Gemini Computer Use. It demonstrates a voice-first AI agent controlling Android at near-native speed — **90% via the `AccessibilityService` UI tree in milliseconds**, and **10% via vision fallback** — without a chat screen, without cloud dependency for core actions, and with hardware panic-stop safety.

### Comparison

| System | Platform | Primary path | Latency | Vision fallback | Chat screen | Hardware panic stop | Open source |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Skydive** | Desktop | GUI / vision-action loop | Seconds per step | Primary loop | Yes / session UI | Not standard | No |
| **Gemini Computer Use** | Desktop | Screenshot + coordinate predictions | Seconds per step | Primary loop | Yes / host UI | Not standard | No |
| **FlowOS** | Android | `AccessibilityService` UI tree (90%) | Milliseconds (local/tree) | Yes (10%, API 30+ / stream) | No (voice + overlay) | Yes (2× Vol Down) | Yes (Apache 2.0 native code) |

**Status:** Research benchmark under active development. Sideload-only (not distributed on Google Play due to `AccessibilityService` policy). All native code is open under Apache 2.0.

---

# FlowOS

[![Platform: Android](https://img.shields.io/badge/platform-Android%208%2B%20(API%2026%2B)-3DDC84?logo=android&logoColor=white)](https://developer.android.com)
[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React%20Native-0.88.2-61DAFB?logo=react&logoColor=black)](https://reactnative.dev)
[![Kotlin](https://img.shields.io/badge/Kotlin-2.3%2B-7F52FF?logo=kotlin&logoColor=white)](https://kotlinlang.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

A native-accelerated, voice-first Android OS automation layer built without a chat screen — designed for opt-in 30-minute background sessions over Bluetooth earbuds. Most tasks run directly on Android's native `AccessibilityService` and `Handler` loop in milliseconds; vision snapshots are only captured when an app exposes no usable text nodes.

---

### What FlowOS Can Actually Do Today

- **UI Automation (background-safe):** Read active window trees with `viewIdResourceName` and screen bounds, run multi-step JSON recipes (`launch`, `sleep`, `waitFor`, `tap`, `tapAt`, `swipe`, `type`, `verifyText`, `back`, `home`, `notifications`, `quickSettings`, `recents`) on Android's main `Handler`, dispatch `longPressAt` and `drag`, and launch apps by package or fuzzy label match.
- **On-Screen Overlay & Vision Fallback:** Draw a floating `WindowManager` status pill with an instant **Stop** button (`onOverlayStopPressed`), highlight target coordinates with a non-touchable ring/tooltip, and take downscaled API 30+ JPEG screen snapshots (`captureScreenBase64`) without `MediaProjection` permission dialogs.
- **File Ops & Instant PDF:** Browse, recursively search, create, rename, copy, move, and delete files across internal storage shortcuts (`Downloads`, `Documents`, `Pictures`, `DCIM`), and generate paginated A4 PDFs directly from text using Android's built-in `PdfDocument` (zero third-party PDF libraries).
- **System & Hardware Control:** Adjust stream volumes (`music`, `ring`, `alarm`, `notification`, `call`), screen brightness (`WRITE_SETTINGS`), ringer mode, DND, auto-rotate, flashlight torch, keep-awake flag, battery status & optimization exemption shortcut, installed app listing, storage stats (`StatFs`), Android 10+ `Settings.Panel` sheets, clipboard read/write, last-known location, and universal share sheet.
- **Comms & Notifications:** Send direct SMS (API 31+ safe), read inbox/OTP SMS, query missed call logs (`.use {}` cursor cleanup), and capture incoming non-ongoing notifications into a bounded 30-item in-memory ring buffer.
- **Proactive Triggers & Scheduling:** Listen for power connect/disconnect, low battery, wired headset plug, and Bluetooth ACL connect/disconnect events (`RECEIVER_EXPORTED` on API 33+), plus schedule Doze-safe background reminder notifications via `AlarmManager.setAndAllowWhileIdle`.
- **Voice, RAG & 3D Avatar:** Continuous foreground PCM listening service (`FlowVoiceService`) with WebSocket streaming (`/ws/live-voice`, `sendControlFrame`, `stopReplyPlayback`), Bluetooth SCO routing, `FlowAudioFocus` music ducking, `FlowSensors` face-down mute & shake-to-wake, Gemini single-shot audio classification (models centralized in `backend/src/config/aiModels.js`) + MongoDB Atlas Vector Search RAG, `msedge-tts` neural Hindi/English TTS, optional on-device LLM (`react-native-litert-lm@0.9.0`), and a 3D VRM companion (`Megumi`) with word-level Hinglish/English/Devanagari lip-sync and dynamic emotes.
- **Hybrid Vision & Dynamic Outcome Narration:** Fast `getScreenTree()` primary path (with multi-window `this.windows` fallback for modal sheets) plus JPEG vision fallback (`POST /api/vision/locate`, `POST /api/vision/ask`, `visionClient.js`) and visual status Q&A (`SCREEN_QUERY`). All 11 action recipes return structured `{ ok, code, context }` facts narrated naturally in the user's language via `POST /api/assistant/narrate` + Edge TTS (local `speakFallback` remains intentionally paused during neural TTS tuning).
- **Gemini Live Full-Bleed Overlay & Zero-Lag Live Streams:** Edge-to-edge `<Modal>` HUD (`GeminiLiveOverlay.jsx`) with throttled `liveFrameCache` preview updates (zero standby bleed, zero tab-bar overlap, decoupled from `FlowScreen` state), plus native 30–60 fps GPU `FlowCameraPreviewView` (`TextureView`) and `FlowFrameDelta` luma-hash duplicate dropping with `pause`/`resume` support on both Camera2 and `MediaProjection` streams.
- **Skydive-Grade Native Control & Safety:** Full-screen non-touchable `FlowAnnotationOverlay` (`circle`, `box`, `arrow`, `label`, virtual pointer with tap ripple, countdown pause banner), **double-tap Volume Down (500 ms) hardware panic stop** (`onPanicStop` → clears annotations & cancels gestures), debounced `onWindowChanged` proactive cues, `pinch` & clipboard-fallback typing, `findNodes`, active notification dismiss/action/`RemoteInput` reply + persistent ring queue, Usage Stats + `QUERY_ALL_PACKAGES` app intelligence, Telecom/DND/OEM auto-start survival, boot-persistent exact triggers (`FlowTriggerStore` + `FlowBootReceiver`), and generic `FlowIntentBridge` escape hatch.
- **Voice Automation Recipes & Local Fast-Path:** Instant client-side `localFastPath.js` for scroll/volume/brightness (zero server round-trip), dynamic `PLAYSTORE_INSTALL` (skips Sponsored/Ad bands), 4-step `PLAYSTORE_UPDATE_ALL`, `PLAYSTORE_CANCEL`, dynamic `SEND_WHATSAPP` / `CALL_WHATSAPP` (in-chat fast path, draft-and-confirm mode, payment-only `isSafeScreen` guard), modular Instagram flows (`igReelsFlow`, `igReelWatchFlow`, `igStoryFlow`, `igPublishFlow`, `igAccountFlow`), voice file management (`FILE_ACTION` + `readFile` / `writeFileBase64` / `stat` / `exists` / `scanMedia`), scoped-storage `FlowMediaStore` (`queryMedia` / `saveMediaToGallery`), lazy permission-gated calling (`MAKE_CALL` / `CALL_CONTACT` / `CALL_PHONE` with duplicate-contact disambiguation), modular **Commerce workflow** (`GET_ORDER_STATUS` notification-first, `ADD_TO_CART` with price/variant guard + vision fallback, `CHECKOUT_GUARD` pause banner — never auto-pays), and Light Cyan Glassmorphism UI.

### Real-World Voice Use Cases Implemented
| Use Case | Example Voice Command | What FlowOS Does |
| :--- | :--- | :--- |
| **Instant Device Controls** | *"Awaz badhao"*, *"Brightness 60%"*, *"Scroll down"* | Executed locally via `localFastPath.js` in milliseconds (no Gemini round-trip) |
| **WhatsApp Messaging & Calls** | *"Send message to Rahul: on my way"*, *"Is chat mein hi bhej do"* | Dynamic tree matching (no hardcoded `viewIds`), draft-and-confirm mode, in-chat fast path, payment-only safety guard |
| **Phone Calling** | *"Call Mom"*, *"Dial 98765…"* | Lazy `READ_CONTACTS` / `CALL_PHONE` check, duplicate-contact disambiguation (`CALL_AMBIGUOUS_CONTACT`), `ACTION_DIAL` fallback |
| **Play Store Management** | *"Install BGMI"*, *"Update all apps"*, *"Cancel download"* | Skips Sponsored/Ad cards, exact button matching, 4-step update flow, `onPackageInstalled` completion detection |
| **Instagram Automation** | *"Scroll next reel"*, *"Reply to story"*, *"Switch account"* | Dynamic tree + Vision fallback, DM-drift guard, mandatory confirmation before publishing posts/reels or replying to stories |
| **Commerce & Order Tracking** | *"Where is my Amazon order?"*, *"Add running shoes to cart"*, *"Open checkout"* | Reads cached Amazon/Flipkart/courier notifications first; checks price/variant mismatches before `Add to Cart`; strictly pauses with `showActionPauseBanner` before checkout/payment |
| **Files, Media & PDFs** | *"Create folder Notes in Downloads"*, *"Save screen text as PDF"* | Direct `MANAGE_EXTERNAL_STORAGE` CRUD + UTF-8/Base64 I/O + `MediaScannerConnection` scan + `MediaStore` gallery query/save + built-in A4 `PdfDocument` export |
| **Visual Screen & Camera Live** | *"Kitna percent download hua?"*, *"What am I looking at?"* | Full-bleed Gemini Live `<Modal>` overlay with throttled frame preview, `POST /api/vision/ask`, and `FlowCameraPreviewView` (30–60 fps GPU preview ready for new build) |
| **Safety & Human Takeover** | *Double-tap Volume Down* (or overlay Stop / `triggerPanicStop()`) | Immediately clears annotations, stops pointer/banner, and halts pending gestures |
| **Media & Alarms** | *"Pause music"*, *"Next track"*, *"Set alarm for 7 AM"* | Background `AudioManager.dispatchMediaKeyEvent`, `AlarmClock` intents, and boot-persistent `FlowTriggerStore` exact alarms (`FlowBootReceiver`) |

- **Latency, Reliability & Safety Hardening (JS/Backend):**
  - **Hedged `audio-shot` fallback (`hedgedRunner.js`):** Fires `VOICE_MODEL_FALLBACK` in parallel after `2200ms`, cancels the loser via `AbortController`, and logs `bytes`, `primary_ms`, `fallback_ms`, and `model`.
  - **In-memory LRU TTS cache (`ttsService.js`):** Caches short repeating confirmations (`MAX=40`, `<=80 chars`, `4500ms` timeout, `150ms` retry) so repeat replies play in `0–2ms`.
  - **Instant `OPEN_APP` routing (`actionExecutor.js`):** Resolves known `APP_SCHEMES` packages first (`< 5ms`) before querying user apps (`10m` cache TTL, `3000ms` cap, `resolve_ms`/`launch_ms` timing logs).
  - **Strict Instagram Reels guard (`igReelsFlow.js` / `igTreeHelpers.js`):** `3500ms` `fetchTree()` timeout cap, `3×300ms` retries, strict `isOnReelsScreen(nodes)` gate before scrolling, and no blind Vision fallback on bottom nav tabs (stops DM drift).
  - **Truth-aligned actions & active-app context (`geminiService.js` / `liveVoiceWs.js`):** Replies strictly match emitted actions, `context` control frames preserve foreground app for in-app searches, and `playStoreInstallRecipe.js` submits searches via `performImeAction()`.
  - **Smooth overlay & WS lifecycle (`useAmbientLoop.js`):** `250ms` native WS start debounce prevents mount reconnect churn, and `resetOverlayLabel()` explicitly resets the native overlay pill to `"FlowOS · Listening"` on completion (`~1.5s`), barge-in, and `action=none` turns.
  - **2-turn slot filling & WhatsApp/IG reliability:** Per-WS `pendingAction` (`45s` TTL) + last 6 `recentTurns` preserve follow-ups (`WHATSAPP_MESSAGE_SLOT`), empty `SEND_WHATSAPP` calls are suppressed server-side (no double-speak), short literal messages (`"hi"`, `"ok"`, `"haan"`) & `confirmBeforeSend` (`type kar do` vs `send karo`) are extracted strictly, WhatsApp `findContactRow` adds phonetic/Contacts fallback with 2-poll fail-fast (`2800ms` tree cap), and Instagram `isOnReelsScreen()` detects real Reels indicators (`Turn sound on`, `Likes View likes`, `Like`+`Comment`, numeric engagement counts) while rejecting Home tray & DMs.

### Current Status (Ready for Final EAS Dev Build)
- **Native modules total:** **62 Kotlin files** across **27 domain sub-packages** (**44 registered Expo modules** + 18 services/receivers/helpers/views).
- **JS bridge organization:** All **35** native JS wrappers cleanly organized under `FlowOS/src/services/native/{media,voice,ui,comms,system}/`, with zero `useSessionStore` require cycles (decoupled via `hudBridge.js`) and strict just-in-time runtime permission checks (no first-launch bulk prompts).
- **All native upgrades compiled in the single final EAS dev build:**
  1. `FlowScreenStreamService.kt`: nullable `intent?.getLongExtra/getIntExtra` fix + `FlowFrameDelta` dedupe + `pause`/`resume`.
  2. `withFlowNativeServices.js` + `AndroidManifest.xml` + `res/xml/file_paths.xml`: `canTakeScreenshot="true"`, `canRequestFilterKeyEvents="true"`, Android 14+ `foregroundServiceType` (`microphone|specialUse`, `mediaProjection`), sideload permissions with `tools:ignore`, `FileProvider` (`${applicationId}.fileprovider`), `FlowNotificationService`, `FlowExactAlarmReceiver`, and `FlowBootReceiver`.
  3. `FlowAccessibilityService.kt` + `FlowAccessibilityWatcher.kt`: multi-window `this.windows` fallback (including `findNodesJson`), double-tap Volume Down panic stop, JS-callable `triggerPanicStop()`, `performImeAction()` (`ACTION_IME_ENTER` + search/enter/go/done/send fallback), debounced `onWindowChanged`, `pinch`, and clipboard-fallback typing.
  4. `FlowOrbView.kt` + `FlowOverlayService.kt` + `FlowAnnotationOverlay.kt`: Siri/Gemini-style glowing Canvas orb, spring glide/tap ripple, and full-screen non-touchable annotation/pointer/countdown overlay.
  5. `FlowVoiceService.kt` + `FlowVoiceModule.kt`: `msg.isNull("action")` guard, `sendControlFrame`, and `stopReplyPlayback()`.
  6. `FlowCameraPreviewView.kt` + `FlowCameraPreviewModule.kt` + `FlowFrameDelta.kt`: 30–60 fps GPU Camera2 preview view + frame-delta dedupe + `captureSnapshotBase64`.
  7. `FlowFileManagerModule.kt` + `FlowMediaStoreModule.kt` + `FlowIntentBridgeModule.kt`: `readFile`/`writeFileBase64`/`stat`/`exists`/`scanMedia`, scoped-storage `MediaStore` query & gallery save, and typed `EXTRA_STREAM` / `ACTION_SEND_MULTIPLE` share intents with `ClipData` + `FileProvider`.
  8. `FlowNotificationService.kt` + `FlowUsageStatsModule.kt` + `FlowAppManagerModule.kt` + `FlowDeviceControlModule.kt` + `FlowTriggerStore.kt` + `FlowBootReceiver.kt`: proactive notifications (`RemoteInput` reply + persistent queue), usage intelligence, Telecom/DND/OEM auto-start survival, and boot-persistent exact alarms.

---

## 1. Why FlowOS Exists (Design Philosophy)

Most mobile AI agent prototypes do the same slow loop: take a full-resolution screenshot, send 1–2 MB to a multimodal model, wait 4–8 seconds, guess `(x, y)` coordinates, tap, repeat. That burns battery, blows through API quotas, and breaks as soon as an animation takes 300ms longer than expected.

FlowOS splits execution into two tiers:

| Path | Share of Tasks | Mechanism | Latency & Cost |
| :--- | :---: | :--- | :--- |
| **Fast Path** | ~90% | `AccessibilityService` UI tree + `FlowAutomationRunner` running on Android `Handler(Looper.getMainLooper())` | Milliseconds · Low token cost · Survives JS background throttling |
| **Vision Fallback** | ~10% | `FlowScreenshotHelper` (`AccessibilityService.takeScreenshot`, API 30+, downscaled to `720px` JPEG) | Only invoked for unlabeled icons, games, or canvas UIs · No `MediaProjection` prompt |

### Why We Moved Multi-Step Recipes Out of JS `setTimeout`
Early WhatsApp and YouTube recipes called `await sleep(900)` in JS after launching the target app. On Android, launching another full-screen app immediately transitions FlowOS to `AppState: background`, causing React Native's JS timer queue to pause or throttle. The recipe would print `Waiting 900ms...` and freeze until the user manually returned to FlowOS.

`FlowAutomationRunner.kt` moves the entire step loop (`launch → waitFor → tap → type → verifyText`) onto Android's native main `Handler`. Delays, `rootInActiveWindow` polling, clicks, and `ACTION_SET_TEXT` keep executing reliably even while FlowOS is in the background.

### Why `AccessibilityService.takeScreenshot` Instead of `MediaProjection`
`MediaProjection` pops up a scary "Start recording or casting with FlowOS?" system dialog on every session and needs its own foreground service type. On Android 11+ (API 30+), `AccessibilityService.takeScreenshot(Display.DEFAULT_DISPLAY, ...)` captures the screen silently using the accessibility permission the user already granted. We copy the `HardwareBuffer` to a software bitmap, downscale to `720px` wide, compress to JPEG (`quality=60`), encode Base64, and recycle/close everything inside `finally`.

### Why No Chat Screen (30-Minute Session Model)
Scrolling chat bubbles force you to pull your phone out and stare at a screen. FlowOS replaces chat with a **Live Orb**, a **3D VRM Avatar tab**, session timer presets (`15m` / `30m` / `45m`), and an activity timeline/memories feed. Sessions are strictly opt-in so microphones, wake locks, and API calls only run when you explicitly turn them on.

### Strict `< 500` LOC Modularity Rule
Every Kotlin and JS file in this repo stays strictly under **500 lines** (most native modules are 35–145 lines). Keeping each Android domain in its own sub-package and each capability in its own `Module` class avoids turning `FlowAccessibilityModule.kt` into an unmaintainable 2,000-line file, and makes it trivial to inspect what changed before running an EAS build.

---

## 2. Architecture Overview

```text
  Voice (Bluetooth SCO / Mic)        OS Broadcasts / Triggers
  (FlowVoiceService /VAD loop)       (Power, Headset, BT ACL, Alarm)
              │                                    │
              ▼                                    ▼
  ┌─────────────────────────────────────────────────────────────────┐
  │                 JS Orchestrator & App Layer                     │
  │  FlowOS/src/hooks/useAmbientLoop.js · useSessionStore.js        │
  │  FlowOS/src/services/actions/actionExecutor.js & recipes/       │
  │  FlowOS/src/services/automation/whatsappRecipe.js               │
  │  FlowOS/src/services/ai/apiClient.js · offlineLlmService.js     │
  └───────────────────────────────┬─────────────────────────────────┘
                                  │
                                  ▼
  ┌─────────────────────────────────────────────────────────────────┐
  │       JS Bridge Wrappers (FlowOS/src/services/native/)          │
  │  Feature-detected requireOptionalNativeModule() + try/catch     │
  │  Safe no-op fallbacks on older dev builds & Expo Go             │
  └───────────────────────────────┬─────────────────────────────────┘
                                  │  Expo Modules JSI / Bridge
                                  ▼
  ┌─────────────────────────────────────────────────────────────────┐
  │      flow-native Kotlin Sub-Packages (27 domains · 40 mods)     │
  │  accessibility/ · assistant/ · browser/ · camera/ · clock/      │
  │  comms/ · device/ · exactalarm/ · files/ · location/ · media/   │
  │  notifications/ · overlay/ · quicktile/ · screenstream/         │
  │  security/ · shortcuts/ · triggers/ · usagestats/ · voice/      │
  └───────────────────────────────┬─────────────────────────────────┘
                                  │
                                  ▼
  ┌─────────────────────────────────────────────────────────────────┐
  │                       Android OS APIs                           │
  │  AccessibilityService · WindowManager · PdfDocument · StatFs    │
  │  AlarmManager · SmsManager · CallLog · LocationManager          │
  │  AudioManager · CameraManager · NotificationListenerService     │
  │  PackageManager · BroadcastReceiver · PowerManager              │
  └───────────────────────────────┬─────────────────────────────────┘
                                  │
                                  ▼
      Structured { ok, ..., reason? } Promises & Native Events
      (onPlaybackStart/End/Rms, onPackageInstalled,
       onNotificationReceived, onPowerEvent, onHeadsetEvent,
       onOverlayStopPressed)
```

### Backend & RAG Pipeline (Voice + Memory)

```text
Mobile (FlowVoiceService PCM WAV / expo-audio M4A)
   │
   ├── WS  /ws/live-voice        (binary 16kHz PCM WAV frames)
   │     ├── MIN_WAV_BYTES = 48000 (~1.5s floor drops coughs/taps)
   │     ├── Stale-request cancellation (abort > 4500ms if new frame arrives)
   │     ├── Wake-word gate when isAwake === false (/\bflow\b/i)
   │     └── 1800ms post-reply echo cooldown
   │
   ├── POST /api/assistant/audio (fallback HTTP multipart upload)
   │
   ▼
Express 5 API (backend/src/)
   ├── 1. Profile context + MongoDB Atlas $vectorSearch (db: flowos)
   │        └── Fallback: in-memory cosine similarity if index absent
   ├── 2. geminiService.js (gemini-3.1-flash-lite 5000ms → 3.5-flash-lite 5500ms)
   │        └── Returns strict JSON: { transcript, intent, emotion, avatarAction, reply, action }
   ├── 3. ttsService.js (msedge-tts neural Hindi/English, 7000ms timeout + 1 fast retry)
   └── 4. Emits text reply immediately, then streams Base64 MP3 audio
```

---

## 3. Project & `flow-native` Directory Tree

```text
Flow OS/
├── backend/                               # Node.js + Express 5 (ES Modules) RAG & Voice API
│   ├── server.js                          # Entry point (dotenv, MongoDB, HTTP + WS, startup banner)
│   └── src/
│       ├── app.js                         # Security headers, CORS, /health, rate limiter, routers
│       ├── config/
│       │   ├── aiModels.js                # Centralized swappable primary/fallback Gemini model names
│       │   └── db.js                      # Mongoose Atlas connection (dbName: "flowos")
│       ├── controllers/                   # auth, profile, memory, assistant controllers
│       ├── middleware/                    # authMiddleware, devUser, errorHandler, rateLimiter
│       ├── models/                        # User.js, MemoryChunk.js
│       ├── routes/                        # rootRoute, authRoutes, profileRoutes, memoryRoutes, assistantRoutes, visionRoutes
│       ├── services/
│       │   ├── embeddingService.js        # Gemini embedding generator
│       │   ├── geminiService.js           # Single-shot audio + RAG + emotion + avatarAction + guards
│       │   ├── liveVoiceWs.js             # /ws/live-voice server with stale-request AbortController & [ws:timing]
│       │   ├── outcomeNarrator.js         # Structured { ok, code, context } -> natural spoken narration
│       │   ├── ragService.js              # $vectorSearch + cosine fallback
│       │   ├── ttsService.js              # msedge-tts Hindi/English + synthesizeSpeechBase64
│       │   ├── visionService.js           # /api/vision/locate & /api/vision/ask multimodal service
│       │   └── weatherService.js          # Cached Open-Meteo weather (Dewas, MP)
│       └── utils/                         # startupBanner, phoneUtils, profileContext, personalizeUtils
│
├── FlowOS/                                # React Native (Expo SDK 58) Android App
│   ├── App.js                             # Root GestureHandler + SafeArea + AppNavigator + ServerWakeUpModal
│   ├── app.json                           # Icons, splash, permissions & plugins (react-native-litert-lm, etc.)
│   ├── eas.json                           # Strictly locked to android.buildType: "apk" on all profiles
│   ├── plugins/withFlowNativeServices.js  # Idempotent sideload perms, services, XML flags & receivers
│   ├── modules/flow-native/
│   │   ├── expo-module.config.json        # Registers all 43 Expo modules (zero Name collisions)
│   │   └── android/src/main/
│   │       ├── AndroidManifest.xml        # Module permissions + Services + Receivers (tools:ignore)
│   │       └── java/com/ayan/flowos/flownative/
│   │           ├── accessibility/
│   │           │   ├── FlowAccessibilityModule.kt      (368L | Name: "FlowAccessibility")
│   │           │   ├── FlowAccessibilityService.kt     (484L | Android AccessibilityService + multi-window)
│   │           │   ├── FlowAccessibilityWatcher.kt     (156L | Panic stop, window watcher, pinch, findNodes)
│   │           │   ├── FlowAutomationRunner.kt         (459L | Native Handler step engine)
│   │           │   ├── FlowGestureExtrasModule.kt      ( 64L | Name: "FlowGestureExtras")
│   │           │   ├── FlowGlobalActionsModule.kt      ( 36L | Name: "FlowGlobalActions")
│   │           │   └── FlowScreenshotHelper.kt         ( 95L | Name: "FlowScreenshot")
│   │           ├── assistant/
│   │           │   └── FlowAssistantService.kt         ( 43L | VoiceInteractionService / Default Assistant)
│   │           ├── audiofocus/
│   │           │   └── FlowAudioFocusModule.kt         ( 82L | Name: "FlowAudioFocus")
│   │           ├── batteryhistory/
│   │           │   ├── FlowBatteryHistoryModule.kt     (128L | Name: "FlowBatteryHistory")
│   │           │   └── FlowBatteryHistoryReceiver.kt   ( 94L | BroadcastReceiver)
│   │           ├── browser/
│   │           │   └── FlowBrowserModule.kt            (107L | Name: "FlowBrowser")
│   │           ├── calendar/
│   │           │   └── FlowCalendarModule.kt           ( 75L | Name: "FlowCalendar")
│   │           ├── camera/
│   │           │   ├── FlowCameraPreviewModule.kt      ( 23L | Name: "FlowCameraPreview")
│   │           │   ├── FlowCameraPreviewView.kt        (134L | 30-60 fps GPU Camera2 TextureView)
│   │           │   ├── FlowCameraStreamModule.kt       (222L | Name: "FlowCameraStream")
│   │           │   └── FlowFrameDelta.kt               ( 34L | Fast downsampled luma hash)
│   │           ├── clipboard/
│   │           │   └── FlowClipboardModule.kt          ( 88L | Name: "FlowClipboardWatch")
│   │           ├── clock/
│   │           │   └── FlowClockModule.kt              ( 52L | Name: "FlowClock")
│   │           ├── comms/
│   │           │   ├── FlowCommsModule.kt              (129L | Name: "FlowComms")
│   │           │   └── FlowContactsModule.kt           (134L | Name: "FlowContacts")
│   │           ├── context/
│   │           │   └── FlowContextModule.kt            (128L | Name: "FlowContext")
│   │           ├── device/
│   │           │   ├── FlowAppManagerModule.kt         (130L | Name: "FlowAppManager")
│   │           │   ├── FlowClipboardModule.kt          ( 44L | Name: "FlowClipboard")
│   │           │   ├── FlowConnectivityModule.kt       (140L | Name: "FlowConnectivity")
│   │           │   ├── FlowDeviceControlModule.kt      (198L | Name: "FlowDeviceControl")
│   │           │   ├── FlowDeviceUtilsModule.kt        (142L | Name: "FlowDeviceUtils")
│   │           │   ├── FlowHardwareModule.kt           ( 63L | Name: "FlowHardware")
│   │           │   ├── FlowIntentBridgeModule.kt       (239L | Name: "FlowIntentBridge" + FileProvider share)
│   │           │   ├── FlowLocationModule.kt           ( 57L | Name: "FlowLocation")
│   │           │   └── FlowShareModule.kt              ( 35L | Name: "FlowShare")
│   │           ├── exactalarm/
│   │           │   ├── FlowBootReceiver.kt             ( 27L | BOOT_COMPLETED / MY_PACKAGE_REPLACED)
│   │           │   ├── FlowExactAlarmModule.kt         (113L | Name: "FlowExactAlarm")
│   │           │   ├── FlowExactAlarmReceiver.kt       ( 51L | BroadcastReceiver)
│   │           │   └── FlowTriggerStore.kt             (126L | SharedPreferences persistent registry)
│   │           ├── files/
│   │           │   ├── FlowFileManagerModule.kt        (266L | Name: "FlowFileManager" + read/base64/stat/scan)
│   │           │   ├── FlowMediaStoreModule.kt         (160L | Name: "FlowMediaStore" + query/gallery save)
│   │           │   └── FlowPdfModule.kt                (134L | Name: "FlowPdf")
│   │           ├── location/
│   │           │   └── FlowLocationModule.kt           ( 84L | Name: "FlowLocationNav")
│   │           ├── media/
│   │           │   └── FlowMediaModule.kt              ( 42L | Name: "FlowMedia")
│   │           ├── nearby/
│   │           │   └── FlowNearbyShareModule.kt        (166L | Name: "FlowNearbyShare")
│   │           ├── notifications/
│   │           │   ├── FlowNotificationModule.kt       ( 95L | Name: "FlowNotifications")
│   │           │   └── FlowNotificationService.kt      (198L | Listener + RemoteInput + persistent queue)
│   │           ├── overlay/
│   │           │   ├── FlowAnnotationOverlay.kt        (309L | Full-screen shapes, pointer & pause banner)
│   │           │   ├── FlowOrbView.kt                  (259L | Siri/Gemini-style Canvas glowing orb)
│   │           │   ├── FlowOverlayModule.kt            (138L | Name: "FlowOverlay")
│   │           │   └── FlowOverlayService.kt           (376L | WindowManager pill, highlight & orb glide)
│   │           ├── quicktile/
│   │           │   └── FlowQuickTileService.kt         ( 48L | Quick Settings TileService)
│   │           ├── screenstream/
│   │           │   ├── FlowScreenStreamModule.kt       (117L | Name: "FlowScreenStream")
│   │           │   └── FlowScreenStreamService.kt      (222L | MediaProjection 1 fps + delta + pause/resume)
│   │           ├── security/
│   │           │   └── FlowBiometricModule.kt          ( 87L | Name: "FlowBiometric")
│   │           ├── sensors/
│   │           │   └── FlowSensorsModule.kt            ( 98L | Name: "FlowSensors")
│   │           ├── shortcuts/
│   │           │   └── FlowShortcutsModule.kt          ( 66L | Name: "FlowShortcuts")
│   │           ├── triggers/
│   │           │   ├── FlowReminderReceiver.kt         ( 52L | BroadcastReceiver)
│   │           │   ├── FlowSchedulerModule.kt          ( 65L | Name: "FlowScheduler")
│   │           │   └── FlowTriggerModule.kt            (114L | Name: "FlowTriggers")
│   │           ├── usagestats/
│   │           │   └── FlowUsageStatsModule.kt         (144L | Name: "FlowUsageStats")
│   │           └── voice/
│   │               ├── FlowBluetoothScoModule.kt       ( 63L | Name: "FlowBluetoothSco")
│   │               ├── FlowTtsFallbackModule.kt        (118L | Name: "FlowTtsFallback")
│   │               ├── FlowVoiceModule.kt              ( 77L | Name: "FlowVoice")
│   │               └── FlowVoiceService.kt             (442L | Foreground PCM + WS + control frame + stop)
│   └── src/
│       ├── avatar/                        # 3D VRM avatar (characters.js, AvatarView, useLipSync, vrmViewerHtml, engine/)
│       ├── components/
│       │   ├── orb/                       # OrbVisualizer, GeminiLiveOverlay, LiveStreamControls, SessionOverlayBadges
│       │   ├── settings/                  # OfflineModelCard, CapabilitiesChecklistCard
│       │   └── navigation/                # FloatingTabBar, ServerWakeUpModal
│       ├── config/theme.js                # Light Cyan Glassmorphism default theme tokens
│       ├── hooks/                         # useAmbientLoop, useProactiveLoop, useVoiceBargeIn, useOverlaySync, useSessionSensors, useLiveStreamSync
│       ├── screens/                       # Flow, Avatar, Memory, Control, Profile, PersonalizeFlow, MemoryStorage, Onboarding, Auth
│       ├── services/
│       │   ├── hudBridge.js               # Zero-dependency pub/sub HUD bus (breaks useSessionStore cycles)
│       │   ├── actions/                   # actionExecutor.js, localFastPath.js, recipeUtils.js, recipes/{commerce,files,instagram,media,playstore,system,whatsapp}/
│       │   ├── ai/                        # apiClient.js (auto __DEV__ IP), liveFrameCache.js, visionClient.js, offlineLlmService.js
│       │   ├── audio/                     # audioService.js, speechService.js
│       │   ├── automation/                # whatsappRecipe.js, whatsappTreeHelpers.js, guidedFixRunner.js
│       │   ├── context/                   # calendarContext.js
│       │   ├── permissions/               # jitPermissions.js (lazy just-in-time requests)
│       │   └── native/                    # 35 JS wrappers grouped into {media,voice,ui,comms,system}/
│       └── store/                         # useSessionStore, useAuthStore, useThemeStore
```

### Native Package → JS Bridge Wrapper Mapping (`FlowOS/src/services/native/{media,voice,ui,comms,system}/`)

| Kotlin Sub-Package | Expo Modules (`Name(...)`) | JS Wrapper Path |
| :--- | :--- | :--- |
| `accessibility/` | `FlowAccessibility`, `FlowGlobalActions`, `FlowGestureExtras`, `FlowScreenshot` | `system/accessibilityService.js`, `system/skydiveControlService.js`, `system/jarvisUtilsService.js`, `ui/skydiveExtrasService.js` |
| `overlay/` | `FlowOverlay` *(+ `FlowOrbView`, `FlowAnnotationOverlay`)* | `ui/skydiveExtrasService.js`, `ui/annotationOverlayService.js` |
| `browser/` | `FlowBrowser` | `comms/browserService.js` |
| `screenstream/` | `FlowScreenStream` | `media/screenStreamService.js`, `media/screenShareService.js` |
| `camera/` | `FlowCameraStream`, `FlowCameraPreview` *(TextureView)* | `media/cameraStreamService.js`, `media/cameraPreviewService.js` |
| `files/` | `FlowFileManager`, `FlowMediaStore`, `FlowPdf` | `system/filesService.js` |
| `device/` | `FlowDeviceUtils`, `FlowSystem`, `FlowAppManager`, `FlowConnectivity`, `FlowHardware`, `FlowClipboard`, `FlowLocation`, `FlowShare`, `FlowDeviceControl`, `FlowIntentBridge` | `system/deviceUtilsService.js`, `system/systemService.js`, `system/deviceExtraService.js`, `system/deviceControlService.js`, `system/intentBridgeService.js`, `system/jarvisUtilsService.js` |
| `comms/` | `FlowComms`, `FlowContacts` | `comms/commsService.js`, `system/callingService.js` |
| `notifications/` | `FlowNotifications` | `comms/notificationService.js`, `comms/notificationActionsService.js` |
| `voice/` | `FlowVoice`, `FlowBluetoothSco`, `FlowTtsFallback` | `voice/voiceService.js`, `voice/bluetoothScoService.js`, `voice/audioFocusService.js` |
| `clock/` | `FlowClock` | `system/jarvisUtilsService.js` |
| `media/` | `FlowMedia` | `system/jarvisUtilsService.js` |
| `triggers/` | `FlowTriggers`, `FlowScheduler` | `system/triggersService.js` |
| `location/` | `FlowLocationNav` | `system/locationService.js` |
| `assistant/` | *(Android `VoiceInteractionService`)* | *(system launcher / Power-button long-press)* |
| `quicktile/` | *(Android `TileService`)* | *(Quick Settings panel tile)* |
| `usagestats/` | `FlowUsageStats` | `system/usageStatsService.js` |
| `security/` | `FlowBiometric` | `system/biometricService.js` |
| `shortcuts/` | `FlowShortcuts` | `ui/shortcutsService.js` |
| `exactalarm/` | `FlowExactAlarm` *(+ `FlowTriggerStore`, `FlowBootReceiver`)* | `system/exactAlarmService.js`, `system/deviceControlService.js` |
| `batteryhistory/` | `FlowBatteryHistory` | `system/batteryHistoryService.js` |
| `context/` | `FlowContext` | `system/contextService.js` |
| `nearby/` | `FlowNearbyShare` | `comms/nearbyShareService.js` |
| `audiofocus/` | `FlowAudioFocus` | `voice/audioFocusService.js` |
| `sensors/` | `FlowSensors` | `system/sensorsService.js` |
| `clipboard/` | `FlowClipboardWatch` | `system/clipboardService.js` |
| `calendar/` | `FlowCalendar` | `system/calendarService.js` |

---

## 4. In-Depth Subsystem Breakdown

### `accessibility/` — UI Tree, Native Step Engine, Gestures & Snapshots
- **`FlowAccessibilityService.kt` (465L):** Singleton `AccessibilityService` exposing `getScreenTreeJson(maxNodes = 120)`. Filters out invisible nodes (`!isVisibleToUser`), empty non-interactive containers, and zero-area bounds **before** counting toward `maxNodes` so dense feeds (YouTube, Instagram, WhatsApp) don't truncate the bottom half of the screen. Each node includes `text`, `contentDescription`, `viewIdResourceName`, `packageName`, `className`, `isVisibleToUser`, `isEditable`, `isClickable`, `isScrollable`, `isEnabled`, `isChecked`, `bounds`, and precomputed `cx`/`cy`. Uses `safeRecycle()` on API `< 33`.
- **`FlowAccessibilityModule.kt` (342L):** Bridge exposing `isEnabled`, `openAccessibilitySettings`, `getScreenTree`, `tapAt`, `swipe`, `scroll`, `clickButtonByText`, `clickByViewId`, `longClickNodeByLabelOrId`, `typeText`, `typeTextIntoTarget` (text/`contentDescription`/`hintText` on API 26+), `globalAction`, `launchAppByPackage`, `nativeDelay`, `runAutomationSteps`, `makePhoneCall` (runtime `CALL_PHONE` check with `ACTION_DIAL` fallback), `launchIntent`, `performDelayedSmartTap`, `isPackageInstalled`, and a dynamic `BroadcastReceiver` on `Intent.ACTION_PACKAGE_ADDED` emitting `onPackageInstalled` (`{ packageName, label, isUpdate, timestamp }`).
- **`FlowAutomationRunner.kt` (460L):** Background-safe `Handler(Looper.getMainLooper())` step engine executing JSON arrays independently of JS timers:
  - `launch`: `{ op: "launch", packageName }`
  - `sleep`: `{ op: "sleep", ms }` (clamped `0..15000`)
  - `waitFor`: `{ op: "waitFor", viewIds?, texts?, packageName?, timeoutMs?, pollMs? }`
  - `tap`: `{ op: "tap", viewIds?, texts?, fuzzy?, optional? }` (walks up 5 parents for `isClickable`, falls back to center `tapAt`; fuzzy matcher normalizes `w`↔`v` for Hinglish spellings)
  - `type`: `{ op: "type", viewIds?, texts?, value, clearFirst? }` (`ACTION_SET_TEXT`)
  - `verifyText`: `{ op: "verifyText", viewIds?, expected, timeoutMs? }`
  - `swipe`: `{ op: "swipe", direction?: "up"|"down"|"left"|"right", startX?, startY?, endX?, endY?, normalized?: true, durationMs?: 280 }` (normalized `0.0..1.0` `DisplayMetrics` coordinates; duration clamped `40..2000ms`, API 24+)
  - `tapAt`: `{ op: "tapAt", x, y, normalized?: true, durationMs?: 60 }`
  - `back` / `home` / `notifications` / `quickSettings` / `recents`: Android `performGlobalAction(...)`
  - Returns `{ ok, stepIndex, op, reason?, label?, pkg? }`.
- **`FlowGlobalActionsModule.kt` (37L):** Separate module for `lockScreen()` (`GLOBAL_ACTION_LOCK_SCREEN`) and `takeScreenshot()` (`GLOBAL_ACTION_TAKE_SCREENSHOT`), guarded at API 28+ (`Build.VERSION_CODES.P`).
- **`FlowGestureExtrasModule.kt` (65L):** Separate module for `longPressAt` (`300..3000ms`, default `700ms`) and `drag` (`200..3000ms`, default `600ms`), both supporting normalized `0.0..1.0` coordinates via `DisplayMetrics`.
- **`FlowScreenshotHelper.kt` (96L):** API 30+ (`Build.VERSION_CODES.R`) `AccessibilityService.takeScreenshot(Display.DEFAULT_DISPLAY, ...)`. Wraps `HardwareBuffer` into a software `Bitmap`, downscales to `maxWidth` (default `720px`), JPEG-compresses (`quality` default `60`, clamped `20..95`), returns `{ ok, base64, width, height }`, and recycles bitmaps + closes `HardwareBuffer` in `finally`.

### `overlay/` — Floating Status Pill, Highlights & Animated Mascot
- **`FlowOverlayService.kt` (439L):** Lightweight programmatic `WindowManager` controller (no XML layouts) using `TYPE_APPLICATION_OVERLAY` on API 26+ (`TYPE_PHONE` fallback below).
  - **Status Pill:** Dark rounded pill (`FlowOS Active`) with a clickable **Stop** button that immediately hides the overlay and emits `onOverlayStopPressed` to JS.
  - **Highlight Ring / Tooltip:** Translucent cyan ring with optional tooltip label positioned using normalized `(x, y)` coordinates and `FLAG_NOT_FOCUSABLE | FLAG_NOT_TOUCHABLE` so touches pass straight through to the app underneath.
  - **Animated Floating Mascot:** Non-touchable circular app-icon view (`applicationInfo.icon`) with native `ObjectAnimator` state loops (`idle` float, `thinking` pulse, `speaking` rapid pulse) and smooth `ValueAnimator` `moveMascotTo(x, y, durationMs, tapPulse)` transitions with a tap-bounce effect (`1.0→0.82→1.15→1.0`).
- **`FlowOverlayModule.kt` (115L):** Exposes `canDrawOverlays()`, `openOverlaySettings()`, `showStatusPill(text?)`, `hideOverlay()`, `showHighlight(...)`, `clearHighlight()`, `showMascot(...)`, `moveMascotTo(...)`, `hideMascot()`, and event `onOverlayStopPressed`. Cleans up views and animators on `OnDestroy`.

### `browser/` — Direct URL & Web Search Intents
- **`FlowBrowserModule.kt` (108L):** `openUrl(url, packageName?)` (prepends `https://`, tries Chrome first with default-browser fallback), `searchWeb(query)` (`ACTION_WEB_SEARCH` with Google Search URL fallback), and `openChromeShortcut("new_tab" | "downloads")`. Wrapped in `browserService.js`.

### `screenstream/` — Live 1 fps MediaProjection Screen Streaming
- **`FlowScreenStreamService.kt` (212L):** Dedicated foreground service (`FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION`) started **only after** receiving valid `MediaProjection` consent data (Android 14+ safe). Captures via `VirtualDisplay` → `ImageReader` (`RGBA_8888`, `maxWidth = 720`), throttled to `1000ms` (`500..5000ms`), JPEG-compressed (`quality = 55`) to Base64, with full `Image`/`Bitmap`/`VirtualDisplay`/`MediaProjection` cleanup.
- **`FlowScreenStreamModule.kt` (106L):** Exposes `startScreenStream`, `stopScreenStream`, `isStreaming`, and events `onScreenFrame` / `onScreenStreamState` via `OnActivityResult`. Wrapped in `screenStreamService.js`.

### `camera/` — Live 1 fps Camera2 Vision Streaming
- **`FlowCameraStreamModule.kt` (190L):** Opens `"back"` or `"front"` lens via `CameraManager` on a dedicated `HandlerThread`, captures `ImageFormat.JPEG` frames throttled by `intervalMs` (`500..5000ms`), downscales to `maxWidth` (`640px`), re-compresses (`quality = 55`), emits `onCameraFrame` (`{ base64, width, height, facing, ts }`) and `onCameraStreamState`. Includes `switchCamera()` and full `OnDestroy` teardown. Wrapped in `cameraStreamService.js`.

### Pure-JS Guided Fix Mode (`FlowOS/src/services/automation/`)
- **`guidedFixRunner.js` (249L):** Interactive step-by-step runner supporting `"guided"` (status pill + `speakFallback` + `showHighlight` + `nativeDelay`) and `"fast"` modes. Supports `launch`, `tap`, `type`, `wait`, `checkToggle` (reads `isChecked` and verifies state after tap), and `back`. Pressing the floating **Stop** button aborts instantly and cleans up.
- **`recipes/settingsFixRecipe.js` (90L):** Reusable `runSettingsGuidedFix({ keyword, desiredState, mode })` for walking users through Android Settings toggles (e.g., Auto-rotate, Do Not Disturb, TalkBack).

### `files/` — Background File Ops & Built-In A4 PDF Generation
- **`FlowFileManagerModule.kt` (200L):** Full CRUD with safe relative path shortcuts (`Downloads`, `Documents`, `Pictures`, `DCIM`, `Music`, `Movies`) resolved against `Environment.getExternalStorageDirectory()` / `getExternalStoragePublicDirectory()`.
  - Permission helpers: `hasStoragePermission()` (`Environment.isExternalStorageManager()` on API 30+) and `openStoragePermissionSettings()`.
  - Operations: `listFiles(path)`, depth-limited recursive `searchFiles(query, path?, maxResults = 30)` (max depth 5, skips hidden dot-folders), `createFolder(path)`, `createFile(path, content?)` (UTF-8), `renameItem(oldPath, newName)` (sanitizes path separators), `copyItem(source, dest)`, `moveItem(source, dest)` (`renameTo` with copy+delete fallback), and `deleteItem(path)` (`deleteRecursively()`).
- **`FlowPdfModule.kt` (135L):** Uses Android's built-in `android.graphics.pdf.PdfDocument` — zero external PDF dependencies.
  - `createPdfFromText(text, fileName?, folder?)`: lays out text on A4 pages (`595×842` PostScript points, `40pt` margins) with `StaticLayout.Builder` (API 23+ with legacy fallback), handles multi-page slicing automatically, saves to `Documents/FlowOS/` by default, closes `PdfDocument` in `finally`, and returns `{ ok, path, fileName, pageCount, sizeBytes }`.

### `device/` — Hardware, System, Apps, Connectivity & Location
- **`FlowDeviceUtilsModule.kt` (143L):** `getVolume(stream?)` / `setVolume(percent, stream?)` (`music`, `ring`, `alarm`, `notification`, `call`, clamped `0..100`), `getBrightness()` / `setBrightness(percent)` (checks `Settings.System.canWrite`, returns `{ ok: false, needsPermission: "WRITE_SETTINGS" }` if missing), `openWriteSettings()`, and `getBatteryInfo()` (`level`, `isCharging`, `chargingType`).
- **`FlowSystemModule.kt` (125L):** `openDialer(number, autoCall)`, `openInternetPanel()`, `openSmsComposer(number, text)`, `shareText(text)`, `isIgnoringBatteryOptimizations()` (API 23+ safe), and `requestIgnoreBatteryOptimizations()` (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` with settings-list fallback).
- **`FlowAppManagerModule.kt` (82L):** `getInstalledApps(includeSystem?)` (`{ packageName, label, isSystem }`), `openAppInfo(packageName)`, and `getStorageInfo()` via `StatFs` on `Environment.getDataDirectory()`.
- **`FlowConnectivityModule.kt` (141L):** `getRingerMode()`, `setRingerMode("normal"|"vibrate"|"silent")` (checks `isNotificationPolicyAccessGranted` for `"silent"`), `setDndMode(enabled)` + `openDndSettings()`, `setAutoRotate(enabled)` (checks `WRITE_SETTINGS`), and `openSettingsPanel("internet"|"wifi"|"volume"|"nfc"|"bluetooth")` (Android 10+ `Settings.Panel` with fallback).
- **`FlowHardwareModule.kt` (64L):** `setTorch(enabled)` via `CameraManager.setTorchMode` (picks first rear flash camera, API 23+ safe) and `setKeepAwake(enabled)` toggling `FLAG_KEEP_SCREEN_ON` on the UI thread.
- **`FlowClipboardModule.kt` (45L):** `getClipboardText()` (handles null/empty/non-text clips) and `setClipboardText(text, label?)`.
- **`FlowLocationModule.kt` (58L):** `getLastKnownLocation()` via `LocationManager` (checks `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`, selects freshest fix across GPS/Network/Passive providers).
- **`FlowShareModule.kt` (36L):** `shareText(text, title?)` via `Intent.ACTION_SEND` (`text/plain`).

### `comms/` — Direct SMS, Missed Calls & Contacts
- **`FlowCommsModule.kt` (130L):**
  - `sendSms(phoneNumber, message)`: checks `SEND_SMS`, uses `getSystemService(SmsManager::class.java)` on API 31+ (`SmsManager.getDefault()` below), and splits long messages via `divideMessage()` / `sendMultipartTextMessage()`.
  - `getRecentSms(limit = 15)`: checks `READ_SMS`, queries `content://sms/inbox` (`DESC`, clamped `1..50`), closes cursor safely with `.use {}`.
  - `getMissedCalls(limit = 15)`: checks `READ_CALL_LOG`, queries `CallLog.Calls.CONTENT_URI` filtered by `MISSED_TYPE`, closes cursor safely with `.use {}`.
- **`FlowContactsModule.kt` (135L):** `searchContacts(query, limit?)` (`READ_CONTACTS`, `.use {}` cursor cleanup), `addContact(name, phoneNumber, email?)` (`WRITE_CONTACTS`, `ContentProviderOperation` batch insert), and zero-permission `openAddContactIntent(name?, phoneNumber?)`.

### `notifications/` — Bounded Notification Reader
- **`FlowNotificationService.kt` (92L):** Extends `NotificationListenerService`. Drops ongoing, empty, and self notifications; extracts `packageName`, `appLabel`, `title`, `text` (preferring `EXTRA_BIG_TEXT`), and `timestamp` into a synchronized **30-item in-memory ring buffer**.
- **`FlowNotificationModule.kt` (74L):** Exposes `isNotificationAccessEnabled()`, `openNotificationAccessSettings()`, `getRecentNotifications(packageName?, limit?)`, `clearRecentNotifications()`, and live event `onNotificationReceived`.

### `voice/` — Foreground Listening, Playback Sync & Bluetooth SCO
- **`FlowVoiceService.kt` (421L):** Android foreground service (`foregroundServiceType="microphone"`) with `PARTIAL_WAKE_LOCK`, `AudioRecord` (16 kHz mono PCM), VAD endpointing (`550ms` silence / `8s` cap), OkHttp WebSocket client (`/ws/live-voice`), lock-screen guard for sensitive actions, barge-in detection, `MediaPlayer` MP3 playback (`prepareAsync()`), and optional `Visualizer` RMS sampling (`~45ms` throttle). Emits `onTranscript`, `onAction`, `onBargeIn`, `onServiceState`, `onPlaybackStart { durationMs }`, `onPlaybackEnd`, and `onPlaybackRms { rms }`.
- **`FlowVoiceModule.kt` (62L):** Lifecycle bridge (`startVoiceService`, `stopVoiceService`, `isVoiceServiceRunning`).
- **`FlowBluetoothScoModule.kt` (64L):** Routes mic input through Bluetooth earbuds using `AudioManager.setCommunicationDevice()` on Android 12+ (API 31+) with legacy `startBluetoothSco()` fallback below API 31.
- **`FlowTtsFallbackModule.kt` (119L):** Offline Android `TextToSpeech` backup (`speakFallback`, `stopFallback`, `isTtsAvailable`) using `QUEUE_FLUSH` and `hi-IN`/`en-IN` locale resolution, shutting down cleanly in `OnDestroy`.

### `clock/` — Native Alarms & Timers
- **`FlowClockModule.kt` (53L):** `setAlarm(hour, minute, message?, skipUi?)` (`AlarmClock.ACTION_SET_ALARM`) and `setTimer(seconds, message?, skipUi?)` (`AlarmClock.ACTION_SET_TIMER`), defaulting `skipUi = true` with `FLAG_ACTIVITY_NEW_TASK`.

### `media/` — Background Media Controls
- **`FlowMediaModule.kt` (43L):** `sendMediaKey(action)` dispatching `KeyEvent.ACTION_DOWN` + `ACTION_UP` via `AudioManager.dispatchMediaKeyEvent` for `playPause`, `play`, `pause`, `next`, `previous`, and `stop`.

### `triggers/` — Hardware Events & Doze-Safe Reminders
- **`FlowTriggerModule.kt` (115L):** Dynamically registers a `BroadcastReceiver` in `OnCreate` (`Context.RECEIVER_EXPORTED` on API 33+) and unregisters safely in `OnDestroy`:
  - `ACTION_POWER_CONNECTED`, `ACTION_POWER_DISCONNECTED`, `ACTION_BATTERY_LOW` → `onPowerEvent { type, timestamp }`.
  - `ACTION_HEADSET_PLUG`, `BluetoothDevice.ACTION_ACL_CONNECTED`, `BluetoothDevice.ACTION_ACL_DISCONNECTED` → `onHeadsetEvent { type, deviceName, connected, timestamp }`.
- **`FlowSchedulerModule.kt` (66L):** `scheduleReminder(id, triggerAtMs, title, body)` using `AlarmManager.setAndAllowWhileIdle` (avoids restricted exact-alarm crashes on API 31+) and `cancelReminder(id)`.
- **`FlowReminderReceiver.kt` (53L):** Posts a high-priority notification on channel `flowos_reminders_channel` even when FlowOS is closed.

---

## 5. Permissions & OEM Survival Guide

### Android Permissions (`modules/flow-native/android/src/main/AndroidManifest.xml`)

| Permission | Used By | Why |
| :--- | :--- | :--- |
| `WRITE_SETTINGS` | `FlowDeviceUtilsModule`, `FlowConnectivityModule` | Set screen brightness and auto-rotate |
| `SET_ALARM` (`com.android.alarm.permission.SET_ALARM`) | `FlowClockModule` | Silent alarm/timer creation without ColorOS `SecurityException` |
| `QUERY_ALL_PACKAGES` | `FlowAppManagerModule`, `FlowAccessibilityModule` | List installed apps & check install status |
| `ACCESS_NOTIFICATION_POLICY` | `FlowConnectivityModule` | Toggle DND and `silent` ringer mode |
| `ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION` | `FlowLocationModule` | One-shot last-known location lookup |
| `SEND_SMS` / `READ_SMS` | `FlowCommsModule` | Direct SMS sending and inbox/OTP reading |
| `READ_CALL_LOG` | `FlowCommsModule` | Query missed calls |
| `POST_NOTIFICATIONS` | `FlowReminderReceiver`, `FlowVoiceService` | Post reminders and foreground service notification |
| `SYSTEM_ALERT_WINDOW` | `FlowOverlayService` | Draw floating status pill & highlight ring |
| `MANAGE_EXTERNAL_STORAGE` | `FlowFileManagerModule`, `FlowPdfModule` | All Files Access on Android 11+ (API 30+) |
| `READ_EXTERNAL_STORAGE` (`maxSdkVersion="32"`) | `FlowFileManagerModule` | Legacy file read compatibility |
| `WRITE_EXTERNAL_STORAGE` (`maxSdkVersion="28"`) | `FlowFileManagerModule` | Legacy file write compatibility |
| `READ_CONTACTS` / `WRITE_CONTACTS` | `FlowContactsModule` | Search contacts and direct batch insert |
| `FOREGROUND_SERVICE_MEDIA_PROJECTION` | `FlowScreenStreamService` | Low-FPS `MediaProjection` live screen streaming |
| `CAMERA` | `FlowCameraStreamModule` | Low-FPS Camera2 live vision streaming |
| `PACKAGE_USAGE_STATS` | `FlowUsageStatsModule` | Screen-time & top-app foreground summary |
| `USE_BIOMETRIC` | `FlowBiometricModule` | Fingerprint/face confirmation for risky actions |
| `SCHEDULE_EXACT_ALARM` | `FlowExactAlarmModule` | Exact Doze-safe alarms (`setExactAndAllowWhileIdle`) |
| `BIND_VOICE_INTERACTION` | `FlowAssistantService` | Register FlowOS as default digital assistant |
| `BIND_QUICK_SETTINGS_TILE` | `FlowQuickTileService` | One-tap Quick Settings tile |

### Additional App Permissions (`FlowOS/app.json`)
`RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `BLUETOOTH`, `BLUETOOTH_ADMIN`, `BLUETOOTH_CONNECT`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `FOREGROUND_SERVICE_LOCATION`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `SCHEDULE_EXACT_ALARM`, `READ_CONTACTS`, `CAMERA`, `READ_CALENDAR`, `WRITE_CALENDAR`, `WAKE_LOCK`, `CALL_PHONE`, `READ_MEDIA_*`.

### Aggressive OEM Checklist (ColorOS / Realme, MIUI, OneUI)
Stock Android documentation rarely mentions this, but OEM battery managers will kill background services silently unless you enable these once on the phone:

- [ ] **Battery:** Set FlowOS to **Unrestricted** / **Allow background activity** (use `requestIgnoreBatteryOptimizations()`).
- [ ] **Auto-launch / Auto-start:** Enable for FlowOS in OEM app settings.
- [ ] **Lock in Recents:** Pin FlowOS in the app switcher so "Clear all" doesn't kill `FlowVoiceService`.
- [ ] **Accessibility Service:** Enable **FlowOS** in *Settings → Accessibility*. (On Android 13+ sideloaded APKs, open *App Info → ⋮ → Allow restricted settings* first.)
- [ ] **Notification Access:** Enable **FlowOS Notification Reader** for WhatsApp/SMS reading.
- [ ] **Display over other apps (`SYSTEM_ALERT_WINDOW`):** Required for the floating status pill & highlight rings.
- [ ] **All Files Access (`MANAGE_EXTERNAL_STORAGE`):** Required for `FlowFileManager` and saving PDFs outside app-private storage.
- [ ] **Do Not Disturb Access:** Required for `setDndMode()` and `setRingerMode("silent")`.
- [ ] **Modify System Settings (`WRITE_SETTINGS`):** Required for `setBrightness()` and `setAutoRotate()`.

---

## 6. JS Automation Recipes (Real Examples)

### 1. Background-Safe Multi-Step UI Automation (Normalized Coordinates)

```js
import { runAutomationSteps } from "./src/services/native/accessibilityService";

// Runs completely on Android's native Handler — does not freeze when FlowOS backgrounds
const res = await runAutomationSteps([
  { op: "launch", packageName: "com.whatsapp" },
  { op: "waitFor", packageName: "com.whatsapp", timeoutMs: 5000 },
  { op: "tap", viewIds: ["com.whatsapp:id/my_search_bar_view"], texts: ["Ask Meta AI or Search"], fuzzy: true },
  { op: "type", viewIds: ["com.whatsapp:id/search_src_text"], value: "Vishesh", clearFirst: true },
  { op: "sleep", ms: 450 },
  { op: "tap", texts: ["Vishesh"], fuzzy: true },
  { op: "waitFor", viewIds: ["com.whatsapp:id/entry"], timeoutMs: 4000 },
  { op: "type", viewIds: ["com.whatsapp:id/entry"], value: "On my way" },
  { op: "tap", viewIds: ["com.whatsapp:id/send"], texts: ["Send"] },
]);

console.log(res); // { ok: true, stepIndex: 8, op: "complete" }
```

### 2. Grab Screen Text → Generate a Multi-Page A4 PDF

```js
import { getScreenTree } from "./src/services/native/accessibilityService";
import { createPdfFromText } from "./src/services/native/filesService";

const nodes = await getScreenTree();
const pageText = nodes
  .map((n) => n.text || n.contentDescription)
  .filter(Boolean)
  .join("\n");

const pdf = await createPdfFromText({
  text: pageText,
  fileName: "screen-notes",
  folder: "Documents/FlowOS",
});
// { ok: true, path: "/storage/emulated/0/Documents/FlowOS/screen-notes.pdf", pageCount: 2, sizeBytes: 18422 }
```

### 3. React to Headset Plug & Overlay Stop Button

```js
import { addHeadsetEventListener } from "./src/services/native/triggersService";
import { showStatusPill, addOverlayStopListener } from "./src/services/native/skydiveExtrasService";

const unsubHeadset = addHeadsetEventListener((event) => {
  // { type: "bluetooth_acl", deviceName: "KTW-551", connected: true, timestamp: ... }
  if (event.connected) showStatusPill(`Listening · ${event.deviceName || "Earbuds"}`);
});

const unsubStop = addOverlayStopListener(() => {
  // Stop active voice session or automation immediately
  console.log("User tapped Stop on floating pill");
});

// Cleanup on unmount
// unsubHeadset();
// unsubStop();
```

---

## 7. Getting Started & Build Workflow

### Prerequisites
- Node.js 20+ (backend uses ES modules `"type": "module"`)
- Expo CLI & EAS CLI (`npm install -g eas-cli`)
- Android phone (API 26+ / Android 8.0+) with USB debugging or internal APK installation enabled
- MongoDB Atlas URI & Gemini API key for `backend/.env`

### 1. Start the Backend Server

```powershell
cd backend
npm install
npm run dev
```

Set `EXPO_PUBLIC_API_URL` in `FlowOS/.env` (e.g., `http://<YOUR_LAN_IP>:5000` on a physical phone, or your Render URL in production).

### 2. Run the Single EAS Android Dev Build (Multi-Account Switcher)

FlowOS uses `FlowOS/app.config.js` as the single source of truth so you can switch cleanly between your **primary** (`ayanansarii`) and **backup** (`ayanansari01`) EAS accounts without editing `app.json` manually:

```powershell
cd FlowOS
npm install

# Helper to switch env & verify logged-in account
.\scripts\use-eas-account.ps1 -Account backup   # or -Account primary

# Build directly for either account
npm run eas:build:backup                        # default account (ayanansari01)
npm run eas:build:primary                       # primary account (ayanansarii)
```

All build profiles in `FlowOS/eas.json` (`development`, `preview`, `production`) are locked to `"android": { "buildType": "apk" }` — no `.aab` files are produced.

### 3. Day-to-Day Workflow After Installing the Dev Build

Once the APK is installed, all **44 native Expo modules**, `FlowCameraPreviewView`, `FileProvider`, `react-native-litert-lm@0.9.0`, and Android services are compiled in. Start Metro and iterate purely in JS without rebuilding Kotlin:

```powershell
cd FlowOS
npx expo start --dev-client
```

---

## 8. PalmShare: Gesture-Controlled File Transfer (Planned Module)

**PalmShare** is a planned zero-internet, gesture-triggered peer-to-peer file transfer extension that layers on top of FlowOS's existing native sub-packages — adding only one future Kotlin package (`nearby/`).

### 3-Stage Pipeline

```text
Sender Phone                                       Receiver Phone
────────────                                       ──────────────
1. Hand Gesture (camera/ + MediaPipe 21 landmarks)
   Open Palm → Grab (Fist) to lock active file
             │
             ▼
2. Zero-Internet Discovery & Handshake (nearby/)
   Google Nearby Connections API (P2P_POINT_TO_POINT over BLE)
   Mutual confirmation (optional security/ biometric prompt)
             │
             ▼
3. High-Speed Local Transfer (~20–50 MB/s) ──────► Wi-Fi Direct / local socket payload
   overlay/ floating status pill shows progress    Saves via files/ (Downloads/PalmShare/)
                                                   Release (Open Palm) completes drop
```

1. **Hand Gesture Detection:** Consumes JPEG frames from the existing `camera/` (`FlowCameraStreamModule`) stream into MediaPipe Hand Landmarker (21 3D hand landmarks) to detect **Open Palm** (ready), **Grab / Fist** (pin active file), and **Release / Open Palm** (confirm drop).
2. **Zero-Internet Discovery & Handshake:** A future `nearby/` module using Google Nearby Connections API (`Strategy.P2P_POINT_TO_POINT`) discovers nearby FlowOS devices over BLE with no Wi-Fi router or mobile data required, then runs a short handshake.
3. **High-Speed File Transfer:** Once paired, Nearby Connections upgrades automatically to Wi-Fi Direct / local TCP socket payloads (`~20–50 MB/s`), writes received files directly via `files/` (`FlowFileManagerModule`), and renders live transfer progress through `overlay/` (`FlowOverlayService`).

### Integration Mapping

| Existing / Planned Package | Role in PalmShare |
| :--- | :--- |
| `camera/` (`FlowCameraStreamModule`) | Feeds low-FPS front/rear frames into hand-landmark detection |
| `files/` (`FlowFileManagerModule`) | Reads sender file payload and saves received files to `Downloads/PalmShare/` |
| `overlay/` (`FlowOverlayService`) | Shows floating status pill, transfer progress, and instant Cancel/Stop button |
| `security/` (`FlowBiometricModule`) | Optional fingerprint/face confirmation before sending sensitive files |
| `nearby/` (`FlowNearbyShareModule.kt`) | Wraps Google Nearby Connections (`startAdvertising`, `startDiscovery`, `connectToEndpoint`, `sendFile`, `stopAll`) |

---

## 9. Roadmap & Contributing

### What's Built vs. What's Next
- **Done:** Full **27-domain `flow-native` engine (43 registered Expo modules / 61 `.kt` files)**, **35 domain-organized JS bridge wrappers** (`services/native/{media,voice,ui,comms,system}/`), `FlowAnnotationOverlay` + `FlowOrbView` Siri/Gemini overlay, `FlowAccessibilityWatcher` (double-tap Volume Down panic stop, debounced `onWindowChanged`, `pinch`, `findNodes`, clipboard fallback), `FlowCameraPreviewView` (GPU 30–60 fps `TextureView`) + `FlowFrameDelta` luma-hash dedupe, proactive `FlowNotificationService` (`RemoteInput` reply, actions, dismiss, persistent ring queue), `FlowUsageStats` + `QUERY_ALL_PACKAGES` app intelligence, `FlowDeviceControl` (Telecom, DND, OEM auto-start survival), `FlowTriggerStore` + `FlowBootReceiver`, `FlowIntentBridge` escape hatch, Quick Settings tile, Default Digital Assistant (`VoiceInteractionService`), Biometric confirmation gate, full-bleed `GeminiLiveOverlay` (`<Modal>`), `hudBridge.js` (zero require cycles), `localFastPath.js`, structured narration across all 11 recipes (`/api/assistant/narrate` + Edge TTS), Light Cyan Glassmorphism UI, `CapabilitiesChecklistCard`, `/ws/live-voice`, MongoDB Atlas RAG, `react-native-litert-lm`, 3D VRM avatar (`Megumi`), and `.apk`-locked EAS config.
- **Next:**
  - Run the single EAS Android dev build to test all newly compiled Kotlin upgrades live on device.
  - Wire `GeminiLiveOverlay` to swap seamlessly to `FlowCameraPreviewNativeView` once the new APK is installed.
  - Complete PalmShare gesture pipeline (`camera/` + MediaPipe → `nearby/` → `files/`).
  - User-defined custom automation instructions persisted per account.

## Contributing Guidelines
1. **Keep every file under 500 lines.** If a module grows past ~400 lines, split it into a focused sibling class inside the same domain sub-package.
2. **Respect domain sub-packages.** Place new Kotlin code inside the matching folder under `flownative/` (`accessibility/`, `clock/`, `comms/`, `device/`, `files/`, `media/`, `notifications/`, `overlay/`, `triggers/`, `voice/`).
3. **Keep Expo `Name("...")` strings stable.** Renaming a module name breaks JS wrappers across existing dev builds.
4. **Return structured objects (`{ ok, reason?, ... }`).** Wrap Android API calls in `try/catch`, guard version-specific APIs with `Build.VERSION.SDK_INT`, and recycle cursors/`AccessibilityNodeInfo`/`HardwareBuffer` resources in `finally` or `.use {}`.
5. **Do not commit `.env` files, API keys, or `desktop.ini`.** All of these are ignored in `.gitignore`.

---

## Benchmark & Reproducibility

A reproducible benchmark harness is planned under `benchmarks/` (no published benchmark numbers yet):

- `benchmarks/tasks.json` — 50 common voice commands spanning app launches, messaging, scrolling, system toggles, Play Store flows, and file operations.
- `benchmarks/run_benchmark.js` — automated runner executing tasks and recording per-step millisecond timings.
- `benchmarks/results/` — per-device JSON result logs (device model, Android API, OEM skin, build profile).

### Planned Metrics
- **Task success rate** (end-to-end pass / partial / fail per command category)
- **Latency breakdown** (fast-path & UI-tree execution vs. vision-fallback turns)
- **Token cost per task** (cloud vs. zero-Gemini offline local mode)
- **30-minute battery drain** (active session screen-on and backgrounded)
- **OEM background survival** (session stability across ColorOS / MIUI / OneUI power management)

---

## Security & Privacy Model

- **Opt-in sessions only:** Background voice, overlay, and automation run only during an explicit user-started session.
- **No background exfiltration:** Core UI actions, fast-path commands, and local FocusMate/offline flows execute on-device without streaming data to external servers.
- **Hardware panic stop:** Double-tapping **Volume Down** immediately stops active automation and clears overlays (`FlowAccessibilityWatcher`).
- **Payment-only `isSafeScreen` guard:** Sensitive payment and checkout screens pause automation automatically — FlowOS never completes payments or enters credentials on its own.
- **Just-in-time (JIT) permissions:** Runtime permissions (camera, Bluetooth/Nearby, calendar, usage stats, storage) are requested only when the user opens or triggers the feature that requires them.

### What FlowOS Cannot Do
- No root access or bootloader privileges.
- No modification or replacement of system apps or OS partitions.
- No unauthorized access to private sandboxed data owned by other apps.

### Known Risks & Mitigations
- **`AccessibilityService` abuse potential:** Accessibility APIs can read visible screen text and dispatch taps. FlowOS mitigates this via explicit opt-in sessions, a hardware double-tap Volume Down panic stop, local-first processing, and strict no-auto-pay / `isSafeScreen` pausing.

---

## Recent Architecture & Offline Voice Upgrades

### Master Offline Voice Pipeline (Zero-Gemini · 100% On-Device)
- **Single-Flight Turn State Machine (`offlineTurnLoop.js`):** Strict phase progression (`BOOT_WARMING → IDLE → LISTENING → THINKING → SYNTHESIZING → SPEAKING → COOLDOWN`) eliminates Turn 1 CPU thrashing by pre-warming neural TTS before arming the foreground mic, shows honest `Thinking…` / `Preparing voice…` states until real audio begins, and triggers subtle `<150ms` haptic acknowledgment at `speechEndMs`.
- **Direct Native `AudioTrack` TTS + Dual-Slot LRU Pool (`sherpaTtsPool.js`):** Migrated to a single `createStreamingTTS()` dual-slot LRU pool (`max = 2` warm voices: Hindi `rohan` + English `ryan`, `0ms` swap reload) feeding float PCM directly into native Android `AudioTrack` (`startPcmPlayer` / `writePcmChunk` / `stopPcmPlayer`) — zero temp `.wav` writes, zero ExoPlayer setup lag, instant barge-in cancellation, and a lazy **Tier 0 Reflex PCM Cache** (up to 10 short phrases ≤ 3.2s) for instant repeat responses.
- **Stage 3 Live Streaming STT (`sherpaStreamingStt.js` + `offlineSttAdapter.js`):** Optional on-device English streaming via `sherpa-onnx` `OnlineRecognizer` (`streaming-zipformer-en-20m`, component-wise int8 pruning preserving `decoder*.onnx` when unquantized, `100–200ms` chunk batching, throttled live captions, endpoint detection, instant tap-to-stop). Decoupled `offlineSttAdapter.js` guarantees at most **1 STT engine** (Streaming EN vs Whisper Tiny HI/EN) resides in 6 GB RAM at any time.
- **Model-Agnostic Plain-Text Voice Profile (`localVoiceProfile.js`):** Drops slow JSON wrappers for plain spoken text, strips `<think>...</think>`, markdown, `\uFFFD`, and dual-language translation tails (`In Hindi:` / `In English:`), enforces script-aware token budgets (English `24–28` tok / `22` thermal, Hindi Devanagari `48–56` tok / `76` detail), trims `max_tokens` cleanly to the last sentence boundary, and infers avatar mood with `0` LLM tokens.
- **GPU (OpenCL) Crash-Guard & Benchmark (`llmBackendGuard.js` + `GenerationConfigCard.jsx`):** `AUTO / CPU / GPU (OpenCL)` backend selector with `gpu_probe_in_progress` crash-guard (sets flag before GPU load, runs 1-token smoke decode, auto-locks safely back to CPU if the previous run died natively) plus a one-tap **Benchmark CPU vs GPU** runner saved per `modelId`.
- **Avatar 3D Frame Throttling (`vrmViewerHtml.js` + `useLipSync.js`):** Dynamically throttles Three.js `requestAnimationFrame` down to `2 fps` during `THINKING` / `action_running` (freeing Mali-G57 GPU & A76 CPU bandwidth) and restores smooth `30 fps` during `SPEAKING` with clamped `clock.getDelta() <= 0.05`.
- **Hallucination Shield & Fuzzy Tier 0 Intents (`pcmVadHelper.js` + `localIntentRouter.js`):** Adaptive floor-relative VAD trimming, sliding-window Whisper repetition deduplication, non-speech artifact filtering (`(sad music)`, `[music]`, `[BLANK_AUDIO]`, `"Thank you for watching."`), and phonetic wake/greeting aliases (`"high floor"`, `"hi flo"`, `"hey flow"`, time/date/identity) executing with `0` LLM calls.
- **Smoothed Telemetry (`localTelemetry.js`):** EWMA smoothing eliminates jittery mid-stall `t/s` spikes during prefill, paired with unified `[offline:turn]` micro-trace logging (`tts_mode`, `tts_cache`, `tier0_cache`, `end_drift_ms`, `backend`, `filtered`).

### Proactive Context-Aware Voice Layer (Offline + Online)
- **Hardcoded App-Level Wake-Word Gate (`services/wake/wakeWordGate.js` + `liveVoiceWs.js`):** Keeps active 30-minute sessions silent on background side-talk while waking on `"Hey Flow"`, `"Hi Flow"`, `"Flow OS"`, `"FlowOS"`, Devanagari variants (`"हे फ्लो"`, `"हाय फ्लो"`), and configurable standalone `"Flow"` (`Standard` vs `Strict` mode). Blocks compound-noun false positives (`cash flow`, `workflow`, `airflow`), provides an instant `< 1s` `wake_only` acknowledgment, and routes all substantive post-wake requests to the live LLM.
- **Selective Ambient Context → RAG Buffer (`services/wake/ambientMemoryBuffer.js` + `liveVoiceWs.js`):** Silently captures meaningful room context (tasks, deadlines, events, preferences, facts) while scrubbing OTPs, PINs, passwords, Aadhaar/PAN, and phone numbers **before** storage. Strictly prevents online double-saving (`mode === "online"` handled server-side only; `mode === "offline"` buffered locally with 48h TTL). Server-side pruning caps `sessionId: "ambient_context"` rows at the newest `25` entries and guards the `500 KB` `MEMORY_LIMIT_BYTES` cap without ever touching `category: "profile"`. Includes one-tap **Clear Ambient Buffer (Local + Cloud)** backed by `DELETE /api/memory/ambient` and `{ type: "clear_ambient" }`.
- **Hybrid LLM-Generated Session Greetings (`geminiService.js` + `sessionGreetingComposer.js` + `offlineWakeOrchestrator.js`):**
  - *Online:* `liveVoiceWs.js` generates a fresh 1-sentence (`<= 14–16` words) greeting via `generateSessionGreeting()` (`2.5s` timeout cap) using IST time, user profile, battery, audio source, top recent memories, and language — falling back to concise dynamic templates only on error/timeout.
  - *Offline:* Boots in `0ms` by consuming a one-shot cached local LLM (`LFM 2.5`) greeting from AsyncStorage (`12h` TTL, word-count/language guard, urgent `<= 15%` battery override), pre-warmed quietly when a warm session ends.
- **WS Control Sync & `10s` Post-Playback Follow-Up Window (`wakeSessionController.js` + `useAmbientLoop.js` + `useSessionStore.js`):** Pushes `{ type: "wake_config", ... }` over the compiled `sendControlFrame()` bridge on WS connect and on every Settings toggle change, replaces the old hardcoded `25s` awake override with dynamic `awakeWindowMs` (`10s` default), and starts the `FOLLOWUP_WINDOW` countdown strictly **after** greeting/reply audio playback completes (`onPlaybackEnd`). *(Note: native `FlowVoiceService.kt` currently forwards `transcript`, `reply`, and `audio` events only, so JS also drives the post-playback window deterministically alongside a ready `wake_state` listener for future builds.)*
- **Stage 4 Offline Speed-Polish (`sherpaTtsPool.js`, `localTtsService.js`, `litertManager.js`, `pcmVadHelper.js`):** Added post-LLM Clause-1 fast start (`PCM_FIRST_CHUNK = 1536`, deferred `onPrepared()`, deadline cap `totalDurMs + 480ms`) keeping `allowOverlap = false` during LLM decode, parallelized `Promise.all` model path lookups, 1-token XNNPACK CPU warm-up on model load, `maxMs: 8000` Whisper capture cap, non-adjacent phrase repetition deduplication, bilingual prompt hint, and extracted `offlineWakeOrchestrator.js` (`wake/` at `5/5`, `offlineTurnLoop.js` trimmed to `433L`).
- **Stage 5 Stabilization & Final Polish (`offlineWakeOrchestrator.js`, `sherpaTtsPool.js`, `lipSyncEngine.js`, `useLipSync.js`, `useVoiceBargeIn.js`, `pcmVadHelper.js`):**
  - Added monotonic `sessionToken` prewarm cancellation (runs **only** on explicit **End Session** after `1500ms` idle debounce, never on abrupt restart/app-state bounces) and `60s` duplicate-greeting suppression.
  - Eliminated redundant `getInstalledModelPath()` / `requestDuckFocus()` / AsyncStorage hot-path calls (`cachedVoicePaths`, `duckHeld`, `retrieveAmbientContextSync()`), warmed the active STT engine during `BOOT_WARMING`, logged `[offline:stt_mode]`, `[litertManager] warmup_ms=`, `pre_ms=`, `open_ms=`, `c2_wait_ms=`, and `tail_ms=`, and normalized `tier0` PCM cache keys across casing/whitespace/punctuation.
  - Fixed `onPrepared()` → `onFirstAudio()` ordering and added non-restarting `extend` events (`lipSyncEngine.js` / `useLipSync.js` / `vrmViewerHtml.js`) so `clauses=2` replies report full combined `durationMs` and extend the `AudioTrack` deadline cap by `c2_wait_ms + 420ms` (preventing final-word cutoff).
  - Anchored `FOLLOWUP_WINDOW` (`7000ms` default) to `speechStartMs`, added multi-speaker dialogue dash filtering, tightened noise-resistant barge-in (`shouldTriggerBargeIn`: `> -16 dB`, `+22 dB` above floor, `4` sustained hits `~880ms`, instant manual tap/stop preserved), unified `AMBIENT_STANDBY` status pill / `LocalEnginePill` `t/s` visibility, and added an honest `lfm2.5-1.2b` offline Hindi prompt guard.

### Scalable Modular Folder Architecture & Build Fixes
- **Strict `<= 5` Code Files per Folder:** Reorganized 11 overcrowded folders (`89` moved files, `325` rewritten imports, `0` unresolved imports, `0` circular dependencies, `0` files ≥ 500 lines) across `services/native/system/` (`accessibility/`, `files/`, `device/`, `telemetry/`, `personal/`), `services/offline/` (`core/`, `llm/`, `voice/`, `sherpa/`), `screens/` (`auth/`, `home/`, `manage/`), `hooks/` (`voice/`, `sync/`), `avatar/engine/` (`lipsync/`, `scene/`), `services/palmshare/`, `services/actions/files/`, `recipes/instagram/flows/`, `components/orb/live/`, and settings `cards/`.
- **Jarvis Voice File Operations & HUD:** End-to-end `FILE_ACTION` pipeline (`list`, `search`, `stat`, `copy`, `move`, `rename`, `read`, `write`, `mkdir`, `delete`, `scanMedia`) with `FileJarvisHud` and offline Hinglish/English routing.
- **EAS Duplicate MMKV Gradle Fix (`plugins/withExcludeDuplicateMmkv.js`):** Excludes conflicting `com.tencent:mmkv-shared` from Gradle resolution while preserving `io.github.zhongwuzw:mmkv:2.4.1` for `react-native-mmkv`.

### Complete Project Updates Through Production Release (`1fc0a60`)
Current repository footprint: **69 Kotlin files** · **46 registered Expo modules** · **241 `FlowOS/src` JS/JSX files** · **39 `backend/src` JS files** · every file strictly `< 500L` and every `FlowOS/src/**` folder `<= 5/5`.

- **Universal Autonomous Visual Agent (`services/autonomousAgent/` + `services/visualAgent/` + `backend/src/services/visualAgentStep.js`):**
  - **Set-of-Mark `[1..N]` Hybrid Grounding:** Combines numbered accessibility marks (`tap_mark`, `long_press_mark`, `multi_tap` for batch multi-image selection, `drag`, `type_text` + `submitIme`, `press_back`) with normalized `0..1000` coordinate fallback for custom WebViews/PWAs/canvas views.
  - **Exact Coordinate Mapper (`coordMapper.js`):** Maps `norm_1000`, `image_px` (`imgWidth × imgHeight`), `norm_01`, and `screen_px` straight into physical `screenWidth × screenHeight` px using atomic `captureFrameAndTree()` geometry (`statusBarTop`, `navBarBottom`, `cutout*`) — zero Y-axis drift or double scaling.
  - **Self-Correction Loop (`selfCorrectionEngine.js`):** Verifies before/after UI tree signatures and pixel hashes, performs local nudge retries on unlabelled `tap_xy` misses, and passes structured `lastActionFailed` feedback to `POST /api/vision/step` instead of repeating dead taps.
  - **Universal Recipe Handoff & Safety Fix:** Play Store install/update recipes hand off seamlessly to `runVisualTask(...)` on unexpected layouts. `visualSafetyGate.js` and `recipeUtils.js` ignore app-title substrings (`"UPI"`, `"Bank"`, `"Wallet"`, `"Loan"`) inside app stores, browsers, and launchers — pausing strictly on active finance/payment foreground packages, `isPassword === true`, or interactive OTP/PIN/CVV prompts.
  - **Post-Screen Follow-Up Continuity (`autonomousContextBridge.js`):** Pauses `FOLLOWUP_WINDOW` expiry during active `SCREEN_QUERY` / `VISUAL_TASK` execution (synced via `visual_loop_state` WS frames), refreshes a `12s` follow-up window afterward, and routes immediate commands like `"download kar do"` or `"ispe click karo"` straight to `VISUAL_TASK`.
- **Accessibility Multi-Window & Gesture Primitives (`FlowAccessibilityGestures.kt` + `FlowAccessibilityHelpers.kt`):**
  - Scans sorted `service.windows` (skipping FlowOS's own overlay package and `com.android.systemui`) to eliminate empty-tree stalls on Play Store bottom sheets and system dialogs, exporting rich node metadata (`nodeId`, `bounds`, `hintText`, `isCheckable`, `isSelected`, `windowLayer`).
  - Adds `longPressAt`, `dragFromTo`, `batchTapSequence` (cancels immediately on user touch override or Volume Down panic stop), `clickNodeById`, and `clickNearestClickable`.
- **AI Calling Agent (`FlowCallAgentModule.kt` + `FlowCallStateHelper.kt` + `services/calling/` + `CallingAgentSettingsScreen.jsx`):**
  - End-to-end inbound & outbound SIM call assistance with natural Hinglish/English dialogue via `POST /api/assistant/call-turn` (`callPersonaService.js`), `Ask Me First` / `Auto When Busy` / `Outbound Only` modes, VIP always-ask overrides, confirm-before-dial, speakerphone voice bridge note, persisted call summaries, and global `IncomingCallAgentBanner.jsx` mounted in `AppNavigator.jsx`.
  - Permission parity verified across `withFlowNativeServices.js` and `AndroidManifest.xml` (`CALL_PHONE`, `ANSWER_PHONE_CALLS`, `READ_PHONE_STATE`, `READ_CONTACTS`, `MODIFY_AUDIO_SETTINGS`); registered as module #46 in `expo-module.config.json`.
- **3D Avatar Emotes, Physics Stunts, SVG Icons & Stability (`src/avatar/` + `components/settings/avatar/`):**
  - **27 Realtime Emotes & SI Physics Stunts** (`emoteCatalog.js`, `emotePhysics.js`, `emoteRunner.js`, `emoteSafety.js`) including `jump`, `backflip`, `frontflip`, and `spin_360` with analytical 2-bone IK, tightened mid-air knee tuck, skirt spring-bone damping, and upright `±2π` landings.
  - **27 Dual-Tone SVG Vector Icons (`EmoteSvgIcon.jsx`)** via `react-native-svg` replacing raw emoji tiles across `EmotesModal.jsx` and `AvatarCustomizationScreen.jsx`.
  - **`shy_smile` / `bow` / `cross_arms` Face `NaN` Fix:** Added `"relaxed"` to `emotionKeys` / `EXPR_ALIASES` and `Number.isFinite()` guards in `lipSyncEngine.js` and `vrmViewerHtml.js`.
  - **Tab Keep-Alive & Render Pause:** `AppNavigator.jsx` keeps `<AvatarScreen />` mounted with `rAF` paused (`SET_RENDER_PAUSED`) when `avatarEnabled === true` (instant `0ms` tab switch), while still fully unmounting in Lean Core Mode (`avatarEnabled === false`).
- **Dynamic Response Depth, Hybrid Voice Output & Latency Hardening:**
  - Removed rigid reply word-count caps in `geminiService.js` with `responsePolicy.js` dynamic depth routing (short for actions, full length for essays/explanations).
  - Added **Hybrid Voice Output Mode** (`voiceOutputMode: "cloud_neural" | "local_sherpa"`) pairing Gemini reasoning with local `react-native-sherpa-onnx/tts` audio (`skipTts: true` backend flag; `speakFallback()` strictly paused in default `cloud_neural` mode).
  - Added instant Hinglish outcome templates & `2500ms` cap in `POST /api/assistant/narrate` (`outcomeNarrator.js` untouched) and hardened `ttsService.js` (`2500ms`/`3200ms` retry + warm-client drop on stream close).
- **Habit Learning, Media Trash-First & Clean Multi-Screen Settings:**
  - Added `services/habits/`, `services/media/` (`.FlowOS_Trash` undoable delete, ColorOS privacy-mask fallback, partial SHA-256 duplicate scanner, `POST /api/vision/media/find`), `10 MB` passive RAG memory cap (`category: "profile"` immune), and single-screen personalization.
  - Reorganized **Offline AI** (`OfflineAiHub.jsx`), **FocusMate AI** (`Schedule | Shield | Insights`), and **PalmShare** (`Transfer | Settings | History`) into clean tabbed screens with zero developer jargon.
- **Owner-Only Developer Diagnostics & `expo-updates` OTA:**
  - Added `backend/src/utils/devRole.js` (`isDeveloperEmail`, `requireDeveloper`, quote-safe parsing strictly from `DEV_ADMIN_EMAILS` env var — zero hardcoded emails), `GET /api/assistant/dev-health`, `devLogBuffer.js` (400-entry secret-redacting ring buffer + `ErrorUtils` chaining), and `DevDiagnosticsScreen.jsx` gated exclusively by backend-issued `isDeveloper === true`.
  - Configured `expo-updates@~58.0.25` with `runtimeVersion: { policy: "appVersion" }` in `app.json` and `channel` (`development`/`preview`/`production`) in `eas.json` while keeping `"buildType": "apk"` on all Android profiles.

### Production Build & OTA Update Commands
```powershell
# 1. Standalone Android .apk build (all native modules + expo-updates)
cd FlowOS
npx eas build --platform android --profile production

# 2. Future JS-only OTA updates (after installing the standalone .apk)
npx eas update --channel production --message "OTA update"
```

---

## Contributing

See `CONTRIBUTING.md` for contribution workflow, coding standards, and pull request guidelines (planned).

---

## License

All FlowOS native code is open under the **Apache 2.0** License (full `LICENSE` text to be finalized).
