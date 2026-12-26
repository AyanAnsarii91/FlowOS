/**
 * Step definitions for the animated PalmShare first-time onboarding carousel.
 */
export const ONBOARDING_STEPS = [
  {
    key: "intro",
    title: "What is PalmShare?",
    description:
      "Send photos, PDFs, APKs, and 4–5 GB movies directly between two phones using Bluetooth & Wi-Fi Direct — zero internet, zero routers, and optional hand gestures.",
    hint: "Tip: Both phones need FlowOS open or running in the background.",
  },
  {
    key: "permissions",
    title: "Grant Permissions",
    description:
      "Allow Nearby / Bluetooth, Wi-Fi / Location, and Notifications so devices can discover each other offline and show live transfer progress.",
    hint: "Tap \"Allow\" on the Android dialogs — this step auto-advances once granted.",
    actionLabel: "Open Permissions",
    actionKey: "permissions",
  },
  {
    key: "mode",
    title: "Turn on PalmShare Mode",
    description:
      "Enable the PalmShare master toggle and set a friendly Device Name so your other phone recognizes you instantly during discovery.",
    hint: "Keep \"Keep Screen Awake\" ON for uninterrupted 4–5 GB video transfers.",
  },
  {
    key: "gesture",
    title: "Enable Gesture Mode (Beta)",
    description:
      "Turn on Gesture Mode to let the front camera detect Open Palm and Fist gestures via MediaPipe. Manual Pick File / Media / Shot buttons always remain available.",
    hint: "First load caches MediaPipe WASM/model in WebView; camera permission is requested just-in-time.",
    actionLabel: "Enable Gesture Mode",
    actionKey: "enable_gesture",
    secondaryLabel: "Open Gesture Test",
    secondaryKey: "gesture_test",
  },
  {
    key: "connect",
    title: "Connect to a Nearby Phone",
    description:
      "On Phone A tap Receive (Visible). On Phone B tap Scan Nearby, select the device, verify the 4-digit auth code matches, and tap Accept.",
    hint: "No Wi-Fi router or mobile data required — only keep Wi-Fi & Bluetooth radios ON.",
  },
  {
    key: "hand_flow",
    title: "Grab with Fist, Send with Palm",
    description:
      "Show Open Palm to arm Ready, hold Fist (250ms) to grab your context item, then open your palm (250ms) again to send or scan for a peer.",
    hint: "Hold each gesture cleanly for ~0.25s to prevent accidental triggers.",
  },
  {
    key: "track_cancel",
    title: "Track & Cancel",
    description:
      "Follow live MB/s, ETA, and percentage inside the floating pill. Show Fist again during a transfer — or tap the red Stop button — to cancel immediately.",
    hint: "Received files save to Download/PalmShare/ and verify size before cleaning temp storage.",
  },
  {
    key: "ready",
    title: "You're Ready!",
    description:
      "Everything is set up for fast, private, offline P2P transfers. Start PalmShare now or revisit this guide anytime via \"How to use PalmShare\".",
    hint: "Tap \"Start PalmShare\" to turn on PalmShare Mode right away.",
  },
];
