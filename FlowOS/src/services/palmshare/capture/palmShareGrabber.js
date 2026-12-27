import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { listFiles, queryMedia } from "../../native/system/files/filesService";
import { captureScreenToFile, hasScreenshotToFile } from "../../native/ui/skydiveExtrasService";
import { formatPalmShareBytes, getFileExtension } from "../core/palmShareStore";

const TWO_GB = 2 * 1024 * 1024 * 1024;

export const PICKER_STRATEGY = "expo-document-picker + expo-image-picker";

/**
 * Returns honest warnings for large files (>= 2 GB), folders, and APKs.
 */
export const getFileTransferWarnings = (item) => {
  if (!item) return [];
  const warnings = [];
  if (item.isDirectory) {
    warnings.push("Folders are not sent directly yet. Please select individual files.");
  }
  const size = Number(item.sizeBytes) || 0;
  if (size >= TWO_GB) {
    warnings.push(
      `Large file (${formatPalmShareBytes(size)}): keep screen on, ensure free storage exceeds file size, and note transfers do not auto-resume if interrupted.`
    );
  }
  const ext = getFileExtension(item.fileName || item.name);
  if (ext === ".apk") {
    warnings.push("APK file: installed split APKs cannot be extracted cleanly; only standalone .apk files install directly on the receiver.");
  }
  return warnings;
};

/**
 * Opens Android system document picker WITHOUT copying multi-GB files into cache.
 */
export const pickAnyFile = async () => {
  try {
    const res = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: false,
      multiple: false,
    });
    if (res?.canceled || !res?.assets?.length) return { ok: false, canceled: true };
    const asset = res.assets[0];
    const item = {
      uri: asset.uri,
      fileName: asset.name || `file_${Date.now()}`,
      mimeType: asset.mimeType || "application/octet-stream",
      sizeBytes: Number(asset.size) || 0,
      source: "document_picker",
      isDirectory: false,
    };
    return { ok: true, item, warnings: getFileTransferWarnings(item) };
  } catch (err) {
    return { ok: false, reason: err?.message || "document_picker_failed" };
  }
};

/**
 * Opens Android photo/video picker (zero base64).
 */
export const pickRecentMediaItem = async () => {
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync(false);
    if (!perm?.granted) {
      return { ok: false, reason: "media_permission_denied" };
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      quality: 1,
      allowsMultipleSelection: false,
    });
    if (res?.canceled || !res?.assets?.length) return { ok: false, canceled: true };
    const asset = res.assets[0];
    const fallbackExt = asset.type === "video" ? "mp4" : "jpg";
    const fileName = asset.fileName || `media_${Date.now()}.${fallbackExt}`;
    const mimeType = asset.mimeType || (asset.type === "video" ? "video/mp4" : "image/jpeg");
    const item = {
      uri: asset.uri,
      fileName,
      mimeType,
      sizeBytes: Number(asset.fileSize) || 0,
      source: "image_picker",
      isDirectory: false,
    };
    return { ok: true, item, warnings: getFileTransferWarnings(item) };
  } catch (err) {
    return { ok: false, reason: err?.message || "image_picker_failed" };
  }
};

/**
 * Captures current screen directly to a cache JPEG file (zero base64 over bridge).
 */
export const grabScreenshotFile = async ({ quality = 82, maxWidth = 1080 } = {}) => {
  if (!hasScreenshotToFile) {
    return { ok: false, reason: "screenshot_file_requires_rebuild" };
  }
  const shot = await captureScreenToFile({ quality, maxWidth });
  if (!shot?.ok || !shot?.uri) {
    return { ok: false, reason: shot?.reason || "screenshot_failed" };
  }
  const item = {
    uri: shot.uri,
    path: shot.path,
    fileName: `palmshare_shot_${Date.now()}.jpg`,
    mimeType: "image/jpeg",
    sizeBytes: Number(shot.sizeBytes) || 0,
    source: "screenshot",
    isDirectory: false,
  };
  return { ok: true, item, warnings: [] };
};

/**
 * Optional read-only helpers backed by FlowFileManager / FlowMediaStore.
 */
export const listLocalFiles = (path = "Downloads") => listFiles(path);

export const getRecentMedia = async (limit = 10) => {
  const res = await queryMedia({ kind: "image", limit });
  return res?.ok ? res.items || [] : [];
};

/**
 * Smart grab order:
 * 1) Explicit selected item (if provided)
 * 2) Screenshot-only mode -> captureScreenToFile
 * 3) Ask mode -> return null so UI asks user to pick
 * 4) Smart mode -> latest MediaStore candidate (returned for confirmation) else screenshot fallback
 */
export const resolveSmartGrab = async ({ autoGrabMode = "smart", explicitItem = null } = {}) => {
  if (explicitItem?.uri) {
    return { ok: true, item: explicitItem, needsConfirm: false, warnings: getFileTransferWarnings(explicitItem) };
  }
  if (autoGrabMode === "ask") {
    return { ok: false, needsPicker: true, reason: "select_file_first" };
  }
  if (autoGrabMode === "screenshot_only") {
    return grabScreenshotFile();
  }
  try {
    const recent = await getRecentMedia(1);
    if (recent.length > 0 && recent[0]?.uri) {
      const m = recent[0];
      const item = {
        uri: m.uri,
        fileName: m.displayName || `photo_${Date.now()}.jpg`,
        mimeType: m.mimeType || "image/jpeg",
        sizeBytes: Number(m.sizeBytes) || 0,
        source: "mediastore_latest",
        isDirectory: false,
      };
      return { ok: true, item, needsConfirm: true, warnings: getFileTransferWarnings(item) };
    }
  } catch { /* fall through to screenshot */ }
  return grabScreenshotFile();
};
