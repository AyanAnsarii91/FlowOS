const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withDangerousMod,
} = require("expo/config-plugins");

const SERVICE_NAME = "com.ayan.flowos.flownative.FlowAccessibilityService";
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

const withAccessibilityManifest = (config) =>
  withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0];
    if (!app) return modConfig;

    if (!Array.isArray(app.service)) {
      app.service = [];
    }

    const alreadyAdded = app.service.some(
      (svc) => svc?.$?.["android:name"] === SERVICE_NAME
    );

    if (!alreadyAdded) {
      app.service.push({
        $: {
          "android:name": SERVICE_NAME,
          "android:permission": "android.permission.BIND_ACCESSIBILITY_SERVICE",
          "android:exported": "true",
        },
        "intent-filter": [
          {
            action: [
              {
                $: {
                  "android:name":
                    "android.accessibilityservice.AccessibilityService",
                },
              },
            ],
          },
        ],
        "meta-data": [
          {
            $: {
              "android:name": "android.accessibilityservice",
              "android:resource": "@xml/accessibility_service_config",
            },
          },
        ],
      });
    }

    return modConfig;
  });

/**
 * Expo config plugin registering FlowOS Android Accessibility Service.
 */
module.exports = function withFlowNativeServices(config) {
  config = withAccessibilityXml(config);
  config = withAccessibilityManifest(config);
  return config;
};
