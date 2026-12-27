/**
 * OEM Gallery aliases, ColorOS screen-share mask detection, takeScreenshot fallback,
 * and sensitive-media filter for batch Vision thumbnail uploads.
 * Pure JS helpers (zero RN hard imports — injectable captureScreenFn for Node tests).
 */

export const OEM_GALLERY_PACKAGES = [
  "com.coloros.gallery3d",
  "com.oplus.gallery",
  "com.oneplus.gallery",
  "com.google.android.apps.photos",
  "com.sec.android.gallery3d",
  "com.miui.gallery",
];

const COLOROS_MASK_RE = /\b(?:app\s+content\s+masked|not\s+visible\s+to\s+the\s+other\s+party|content\s+hidden\s+for\s+privacy|tap\s+to\s+unmask|\bunmask\b)\b/i;

const SENSITIVE_MEDIA_RE = /(?:^|[\/_\-. ])(?:otp|upi|gpay|phonepe|paytm|bank|password|passcode|pin|cvv|aadhaar|aadhar|pan[_\- ]?card|secret|private|locked|hidden|vault|safe[_\- ]?folder|\.thumbnails|\.flowos_trash)(?:$|[\/_\-. ])/i;

/**
 * Returns true if the Accessibility UI tree shows ColorOS/Realme screen-share masking.
 */
export const isColorOsContentMasked = (nodes = []) => {
  if (!Array.isArray(nodes) || nodes.length === 0) return false;
  for (const n of nodes) {
    if (!n) continue;
    const blob = `${n.text || ""} ${n.contentDescription || ""}`;
    if (COLOROS_MASK_RE.test(blob)) return true;
  }
  return false;
};

/**
 * Returns true if a file/folder path or name looks sensitive/private and must NOT
 * be uploaded to Gemini batch thumbnail search (POST /api/media/find).
 */
export const isSensitiveMediaItem = (itemOrPath = "") => {
  const pathStr = typeof itemOrPath === "string"
    ? itemOrPath
    : `${itemOrPath?.path || ""} ${itemOrPath?.displayName || ""} ${itemOrPath?.name || ""}`;
  const clean = String(pathStr || "").trim().toLowerCase();
  if (!clean) return true;
  return SENSITIVE_MEDIA_RE.test(clean);
};

export const filterUploadableMedia = (items = []) =>
  (Array.isArray(items) ? items : []).filter((item) => !isSensitiveMediaItem(item));

/**
 * Resolves a fresh screen frame, automatically falling back to AccessibilityService
 * takeScreenshot() when ColorOS masks the MediaProjection stream or frame is blank.
 */
export const captureWithMaskFallback = async ({
  nodes = [],
  streamShot = null,
  captureScreenFn = null,
  quality = 50,
  maxWidth = 540,
} = {}) => {
  const masked = isColorOsContentMasked(nodes);
  const usableStream = Boolean(streamShot?.ok && streamShot?.base64 && !streamShot?.isBlankOrBlack);
  if (usableStream && !masked) {
    return { ...streamShot, masked: false, viaFallback: false };
  }
  if (typeof captureScreenFn === "function") {
    try {
      const snap = await captureScreenFn({ quality, maxWidth });
      if (snap?.ok && snap?.base64) {
        return {
          ok: true,
          base64: snap.base64,
          width: snap.width || 0,
          height: snap.height || 0,
          source: "accessibility_screenshot",
          isBlankOrBlack: false,
          masked,
          viaFallback: true,
        };
      }
      return { ok: false, reason: snap?.reason || "screenshot_failed", masked, viaFallback: true };
    } catch (err) {
      return { ok: false, reason: err?.message || "screenshot_error", masked, viaFallback: true };
    }
  }
  return usableStream
    ? { ...streamShot, masked, viaFallback: false }
    : { ok: false, reason: masked ? "content_masked_no_fallback" : "no_frame", masked, viaFallback: false };
};
