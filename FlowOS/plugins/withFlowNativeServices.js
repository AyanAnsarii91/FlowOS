const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withDangerousMod,
} = require("expo/config-plugins");

const ACCESSIBILITY_SERVICE_NAME = "com.ayan.flowos.flownative.accessibility.FlowAccessibilityService";
const VOICE_SERVICE_NAME = "com.ayan.flowos.flownative.voice.FlowVoiceService";
const NOTIF_SERVICE_NAME = "com.ayan.flowos.flownative.notifications.FlowNotificationService";
const SCREEN_STREAM_SERVICE_NAME = "com.ayan.flowos.flownative.screenstream.FlowScreenStreamService";
const BOOT_RECEIVER_NAME = "com.ayan.flowos.flownative.exactalarm.FlowBootReceiver";
const EXACT_ALARM_RECEIVER_NAME = "com.ayan.flowos.flownative.exactalarm.FlowExactAlarmReceiver";
const FILE_PROVIDER_NAME = "androidx.core.content.FileProvider";
const ACCESSIBILITY_XML_FILENAME = "accessibility_service_config.xml";
const FILE_PATHS_XML_FILENAME = "file_paths.xml";

const FILE_PATHS_XML = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
  <external-path name="external_files" path="." />
  <files-path name="app_files" path="." />
  <cache-path name="app_cache" path="." />
</paths>
`;

const ACCESSIBILITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeAllMask"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagReportViewIds|flagRetrieveInteractiveWindows|flagRequestFilterKeyEvents|flagIncludeNotImportantViews"
    android:canPerformGestures="true"
    android:canRequestFilterKeyEvents="true"
    android:canRetrieveWindowContent="true"
    android:canTakeScreenshot="true"
    android:notificationTimeout="100"
    android:description="@string/app_name" />
`;

const SIDELOAD_PERMISSIONS = [
  { name: "android.permission.SYSTEM_ALERT_WINDOW" },
  { name: "android.permission.POST_NOTIFICATIONS" },
  { name: "android.permission.QUERY_ALL_PACKAGES", ignore: "QueryAllPackagesPermission" },
  { name: "android.permission.PACKAGE_USAGE_STATS", ignore: "ProtectedPermissions" },
  { name: "android.permission.MANAGE_EXTERNAL_STORAGE", ignore: "ScopedStorage" },
  { name: "android.permission.READ_MEDIA_IMAGES" },
  { name: "android.permission.READ_MEDIA_VIDEO" },
  { name: "android.permission.READ_MEDIA_AUDIO" },
  { name: "android.permission.ACCESS_MEDIA_LOCATION" },
  { name: "android.permission.REQUEST_INSTALL_PACKAGES", ignore: "RequestInstallPackages" },
  { name: "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" },
  { name: "android.permission.SCHEDULE_EXACT_ALARM" },
  { name: "android.permission.USE_EXACT_ALARM" },
  { name: "android.permission.RECEIVE_BOOT_COMPLETED" },
  { name: "com.android.alarm.permission.SET_ALARM" },
  { name: "android.permission.WAKE_LOCK" },
  { name: "android.permission.VIBRATE" },
  { name: "android.permission.WRITE_SETTINGS" },
  { name: "android.permission.ACCESS_NOTIFICATION_POLICY" },
  { name: "android.permission.CALL_PHONE" },
  { name: "android.permission.ANSWER_PHONE_CALLS" },
  { name: "android.permission.READ_PHONE_STATE" },
  { name: "android.permission.READ_CONTACTS" },
  { name: "android.permission.MODIFY_AUDIO_SETTINGS" },
  { name: "android.permission.READ_CALL_LOG" },
  { name: "android.permission.CAMERA" },
  { name: "android.permission.FOREGROUND_SERVICE" },
  { name: "android.permission.FOREGROUND_SERVICE_MICROPHONE" },
  { name: "android.permission.FOREGROUND_SERVICE_CAMERA" },
  { name: "android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" },
  { name: "android.permission.FOREGROUND_SERVICE_DATA_SYNC" },
  { name: "android.permission.FOREGROUND_SERVICE_SPECIAL_USE" },
];

const ensurePermission = (manifest, name, ignore) => {
  if (!Array.isArray(manifest["uses-permission"])) {
    manifest["uses-permission"] = [];
  }
  const existing = manifest["uses-permission"].find((p) => p?.$?.["android:name"] === name);
  if (existing) {
    if (ignore && !existing.$["tools:ignore"]) existing.$["tools:ignore"] = ignore;
    return;
  }
  const attrs = { "android:name": name };
  if (ignore) attrs["tools:ignore"] = ignore;
  manifest["uses-permission"].push({ $: attrs });
};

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
      fs.writeFileSync(
        path.join(xmlDir, FILE_PATHS_XML_FILENAME),
        FILE_PATHS_XML,
        "utf8"
      );
      return modConfig;
    },
  ]);

const withFlowManifestEntries = (config) =>
  withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    if (!manifest.$) manifest.$ = {};
    if (!manifest.$["xmlns:tools"]) {
      manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    }

    for (const perm of SIDELOAD_PERMISSIONS) {
      ensurePermission(manifest, perm.name, perm.ignore);
    }

    const app = manifest.application?.[0];
    if (!app) return modConfig;
    if (!Array.isArray(app.service)) app.service = [];
    if (!Array.isArray(app.receiver)) app.receiver = [];
    if (!Array.isArray(app.provider)) app.provider = [];

    // 1. AccessibilityService (panic-stop key filter + screenshot + multi-window)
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

    // 2. FlowVoiceService (Android 14+ foreground microphone + specialUse fallback)
    const voiceSvc = app.service.find((s) => s?.$?.["android:name"] === VOICE_SERVICE_NAME);
    if (!voiceSvc) {
      app.service.push({
        $: {
          "android:name": VOICE_SERVICE_NAME,
          "android:foregroundServiceType": "microphone|specialUse",
          "android:exported": "false",
        },
        property: [
          {
            $: {
              "android:name": "android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE",
              "android:value": "Proactive hands-free AI assistant session",
            },
          },
        ],
      });
    } else if (voiceSvc.$) {
      voiceSvc.$["android:foregroundServiceType"] = "microphone|specialUse";
      voiceSvc.$["android:exported"] = "false";
    }

    // 3. FlowNotificationService (NotificationListenerService)
    if (!app.service.some((s) => s?.$?.["android:name"] === NOTIF_SERVICE_NAME)) {
      app.service.push({
        $: {
          "android:name": NOTIF_SERVICE_NAME,
          "android:label": "FlowOS Notification Reader",
          "android:permission": "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE",
          "android:exported": "true",
        },
        "intent-filter": [
          { action: [{ $: { "android:name": "android.service.notification.NotificationListenerService" } }] },
        ],
      });
    }

    // 4. FlowScreenStreamService (MediaProjection FGS)
    if (!app.service.some((s) => s?.$?.["android:name"] === SCREEN_STREAM_SERVICE_NAME)) {
      app.service.push({
        $: {
          "android:name": SCREEN_STREAM_SERVICE_NAME,
          "android:foregroundServiceType": "mediaProjection",
          "android:exported": "false",
        },
      });
    }

    // 5. Exact Alarm Receiver + Boot Receiver (reboot survival)
    if (!app.receiver.some((r) => r?.$?.["android:name"] === EXACT_ALARM_RECEIVER_NAME)) {
      app.receiver.push({
        $: {
          "android:name": EXACT_ALARM_RECEIVER_NAME,
          "android:exported": "false",
        },
      });
    }

    if (!app.receiver.some((r) => r?.$?.["android:name"] === BOOT_RECEIVER_NAME)) {
      app.receiver.push({
        $: {
          "android:name": BOOT_RECEIVER_NAME,
          "android:enabled": "true",
          "android:exported": "true",
        },
        "intent-filter": [
          {
            action: [
              { $: { "android:name": "android.intent.action.BOOT_COMPLETED" } },
              { $: { "android:name": "android.intent.action.MY_PACKAGE_REPLACED" } },
              { $: { "android:name": "android.intent.action.QUICKBOOT_POWERON" } },
            ],
          },
        ],
      });
    }

    // 6. FileProvider for safe content:// media sharing (ACTION_SEND / ACTION_SEND_MULTIPLE)
    if (!app.provider.some((p) => p?.$?.["android:name"] === FILE_PROVIDER_NAME)) {
      app.provider.push({
        $: {
          "android:name": FILE_PROVIDER_NAME,
          "android:authorities": "${applicationId}.fileprovider",
          "android:exported": "false",
          "android:grantUriPermissions": "true",
        },
        "meta-data": [
          {
            $: {
              "android:name": "android.support.FILE_PROVIDER_PATHS",
              "android:resource": "@xml/file_paths",
            },
          },
        ],
      });
    }

    // 7. Lock-screen wake attributes on MainActivity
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
 * Idempotent Expo config plugin registering FlowOS sideload permissions,
 * Accessibility/Voice/Notification/ScreenStream services, and Boot/Alarm receivers.
 */
module.exports = function withFlowNativeServices(config) {
  config = withAccessibilityXml(config);
  config = withFlowManifestEntries(config);
  return config;
};
