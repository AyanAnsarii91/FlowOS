const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withDangerousMod,
} = require("expo/config-plugins");

const ACCESSIBILITY_SERVICE_NAME = "com.ayan.flowos.flownative.accessibility.FlowAccessibilityService";
const VOICE_SERVICE_NAME = "com.ayan.flowos.flownative.voice.FlowVoiceService";
const ACCESSIBILITY_XML_FILENAME = "accessibility_service_config.xml";

const ACCESSIBILITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeAllMask"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagReportViewIds|flagRetrieveInteractiveWindows"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:notificationTimeout="100"
    android:description="@string/app_name" />
`;

const withAccessibilityXml = (config) =>
  withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "xml"
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, ACCESSIBILITY_XML_FILENAME),
        ACCESSIBILITY_CONFIG_XML,
        "utf8"
      );
      return modConfig;
    },
  ]);

const withFlowManifestEntries = (config) =>
  withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0];
    if (!app) return modConfig;

    if (!Array.isArray(app.service)) {
      app.service = [];
    }

    // 1. Register AccessibilityService
    if (!app.service.some((s) => s?.$?.["android:name"] === ACCESSIBILITY_SERVICE_NAME)) {
      app.service.push({
        $: {
          "android:name": ACCESSIBILITY_SERVICE_NAME,
          "android:permission": "android.permission.BIND_ACCESSIBILITY_SERVICE",
          "android:exported": "true",
        },
        "intent-filter": [
          { action: [{ $: { "android:name": "android.accessibilityservice.AccessibilityService" } }] },
        ],
        "meta-data": [
          { $: { "android:name": "android.accessibilityservice", "android:resource": "@xml/accessibility_service_config" } },
        ],
      });
    }

    // 2. Register FlowVoiceService (foreground microphone service)
    if (!app.service.some((s) => s?.$?.["android:name"] === VOICE_SERVICE_NAME)) {
      app.service.push({
        $: {
          "android:name": VOICE_SERVICE_NAME,
          "android:foregroundServiceType": "microphone",
          "android:exported": "false",
        },
      });
    }

    // 3. Enable showWhenLocked + turnScreenOn on MainActivity for lock-screen replies
    if (Array.isArray(app.activity)) {
      const mainActivity = app.activity.find((a) =>
        String(a?.$?.["android:name"] || "").endsWith("MainActivity")
      );
      if (mainActivity?.$) {
        mainActivity.$["android:showWhenLocked"] = "true";
        mainActivity.$["android:turnScreenOn"] = "true";
      }
    }

    return modConfig;
  });

/**
 * Expo config plugin registering FlowAccessibilityService, FlowVoiceService,
 * and lock-screen wake attributes on MainActivity.
 */
module.exports = function withFlowNativeServices(config) {
  config = withAccessibilityXml(config);
  config = withFlowManifestEntries(config);
  return config;
};
