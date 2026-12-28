/**
 * Thin authenticated HTTP client for POST /api/vision/step.
 * Reuses existing apiClient auth headers/base URL & blocks calls cleanly in offline_only mode.
 */
import client from "../ai/apiClient";
import { isOfflineOnlySync } from "../offline/core/offlineModeStore";
import { recordBlockedCloudCall } from "../offline/core/localTelemetry";

const STEP_TIMEOUT_MS = 12000;

export const requestVisualStep = async (
  {
    goal,
    imageBase64,
    mimeType = "image/jpeg",
    uiTreeText = "",
    foregroundPackage = "",
    history = [],
    lastActionFailed = null,
    geometry = null,
    stepIndex = 0,
    maxSteps = 14,
    language = "hinglish",
  } = {},
  { timeoutMs = STEP_TIMEOUT_MS } = {}
) => {
  if (!goal || !imageBase64) {
    return { ok: false, reason: "missing_goal_or_image" };
  }
  if (isOfflineOnlySync()) {
    recordBlockedCloudCall("/api/vision/step");
    return {
      ok: false,
      offline: true,
      reason: "offline_only_no_cloud_vision",
    };
  }

  try {
    const { data } = await client.post(
      "/api/vision/step",
      {
        goal: String(goal).trim(),
        imageBase64,
        mimeType,
        uiTreeText: String(uiTreeText || "").slice(0, 6000),
        foregroundPackage: String(foregroundPackage || "").slice(0, 100),
        history: Array.isArray(history) ? history.slice(-4) : [],
        ...(lastActionFailed ? { lastActionFailed } : {}),
        ...(geometry ? { geometry } : {}),
        stepIndex: Number(stepIndex) || 0,
        maxSteps: Number(maxSteps) || 14,
        language: language === "en" ? "en" : "hinglish",
      },
      { timeout: timeoutMs }
    );

    if (!data || typeof data !== "object" || data.ok !== true || !data.action) {
      return { ok: false, reason: data?.reason || "invalid_step_response" };
    }
    return data;
  } catch (err) {
    const status = err?.response?.status;
    const msg =
      status === 429
        ? "rate_limited"
        : err?.response?.data?.reason || err?.message || "network_error";
    return { ok: false, reason: msg, status: status || 0 };
  }
};
