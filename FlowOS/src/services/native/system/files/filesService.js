import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const getModule = (name) =>
  Platform.OS === "android" ? requireOptionalNativeModule(name) : null;

const FileManagerNative = getModule("FlowFileManager");
const PdfNative = getModule("FlowPdf");
const MediaStoreNative = getModule("FlowMediaStore");

const safeCall = async (fn, fallback) => {
  try {
    return await fn();
  } catch (err) {
    console.warn("[FilesService] native call error:", err?.message || String(err));
    return fallback;
  }
};

// --- Storage Permission (Android 11+ All Files Access) ---
export const hasStoragePermission = () =>
  FileManagerNative?.hasStoragePermission
    ? safeCall(() => FileManagerNative.hasStoragePermission(), { ok: false, granted: false })
    : Promise.resolve({ ok: false, granted: false, reason: "native_unavailable" });

export const openStoragePermissionSettings = () =>
  FileManagerNative?.openStoragePermissionSettings
    ? safeCall(() => FileManagerNative.openStoragePermissionSettings(), false)
    : Promise.resolve(false);

// --- Core File Operations ---
export const listFiles = (path = "Downloads") =>
  FileManagerNative?.listFiles
    ? safeCall(() => FileManagerNative.listFiles(String(path)), { ok: false, items: [], reason: "error" })
    : Promise.resolve({ ok: false, items: [], reason: "native_unavailable" });

export const searchFiles = (query = "", { path = "", maxResults = 30 } = {}) =>
  FileManagerNative?.searchFiles
    ? safeCall(
        () => FileManagerNative.searchFiles(String(query), path ? String(path) : null, Number(maxResults)),
        { ok: false, results: [], reason: "error" }
      )
    : Promise.resolve({ ok: false, results: [], reason: "native_unavailable" });

export const createFolder = (path = "") =>
  FileManagerNative?.createFolder
    ? safeCall(() => FileManagerNative.createFolder(String(path)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const createFile = (path = "", content = "") =>
  FileManagerNative?.createFile
    ? safeCall(() => FileManagerNative.createFile(String(path), String(content)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const renameItem = (oldPath = "", newName = "") =>
  FileManagerNative?.renameItem
    ? safeCall(() => FileManagerNative.renameItem(String(oldPath), String(newName)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const copyItem = (sourcePath = "", destPath = "") =>
  FileManagerNative?.copyItem
    ? safeCall(() => FileManagerNative.copyItem(String(sourcePath), String(destPath)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const moveItem = (sourcePath = "", destPath = "") =>
  FileManagerNative?.moveItem
    ? safeCall(() => FileManagerNative.moveItem(String(sourcePath), String(destPath)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const deleteItem = (path = "") =>
  FileManagerNative?.deleteItem
    ? safeCall(() => FileManagerNative.deleteItem(String(path)), { ok: false, deleted: false, reason: "error" })
    : Promise.resolve({ ok: false, deleted: false, reason: "native_unavailable" });

// --- Native A4 PDF Generator ---
export const createPdfFromText = ({ text = "", fileName = null, folder = "Documents/FlowOS" } = {}) =>
  PdfNative?.createPdfFromText
    ? safeCall(
        () => PdfNative.createPdfFromText(String(text), fileName ? String(fileName) : null, folder ? String(folder) : null),
        { ok: false, reason: "error" }
      )
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Extended File I/O & Gallery Scan ---
export const readFile = (path = "", encoding = "utf8") =>
  FileManagerNative?.readFile
    ? safeCall(() => FileManagerNative.readFile(String(path), String(encoding)), { ok: false, content: "", reason: "error" })
    : Promise.resolve({ ok: false, content: "", reason: "native_unavailable" });

export const writeFileBase64 = (path = "", base64 = "") =>
  FileManagerNative?.writeFileBase64
    ? safeCall(() => FileManagerNative.writeFileBase64(String(path), String(base64)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const statFile = (path = "") =>
  FileManagerNative?.stat
    ? safeCall(() => FileManagerNative.stat(String(path)), { ok: false, exists: false, reason: "error" })
    : Promise.resolve({ ok: false, exists: false, reason: "native_unavailable" });

export const fileExists = (path = "") =>
  FileManagerNative?.exists
    ? safeCall(() => FileManagerNative.exists(String(path)), false)
    : Promise.resolve(false);

export const scanMedia = (path = "") =>
  FileManagerNative?.scanMedia
    ? safeCall(() => FileManagerNative.scanMedia(String(path)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- MediaStore Query & Scoped-Storage Gallery Save ---
export const queryMedia = (opts = {}) =>
  MediaStoreNative?.queryMedia
    ? safeCall(() => MediaStoreNative.queryMedia(opts), { ok: false, items: [], reason: "error" })
    : Promise.resolve({ ok: false, items: [], reason: "native_unavailable" });

export const hasStreamingSave = Boolean(MediaStoreNative?.saveFileUriToDownloads);

export const saveMediaToGallery = (opts = {}) =>
  MediaStoreNative?.saveMediaToGallery
    ? safeCall(() => MediaStoreNative.saveMediaToGallery(opts), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const saveFileUriToDownloads = (opts = {}) =>
  MediaStoreNative?.saveFileUriToDownloads
    ? safeCall(() => MediaStoreNative.saveFileUriToDownloads(opts), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

// --- Phase 2 Native Helpers (feature-detected for older dev builds) ---
export const hasAllFilesAccess = () =>
  FileManagerNative?.hasAllFilesAccess
    ? safeCall(() => FileManagerNative.hasAllFilesAccess(), false)
    : hasStoragePermission().then((r) => Boolean(r?.granted));

export const computePartialHash = (path = "", chunkBytes = 65536) =>
  FileManagerNative?.computePartialHash
    ? safeCall(() => FileManagerNative.computePartialHash(String(path), Number(chunkBytes) || 65536), { ok: false, hash: "", reason: "error" })
    : Promise.resolve({ ok: false, hash: "", reason: "native_unavailable" });

export const getThumbnailBase64 = (uri = "", { maxPx = 288, quality = 50 } = {}) =>
  MediaStoreNative?.getThumbnailBase64
    ? safeCall(() => MediaStoreNative.getThumbnailBase64(String(uri), Number(maxPx), Number(quality)), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const requestMediaTrash = (uris = []) =>
  MediaStoreNative?.requestMediaTrash
    ? safeCall(() => MediaStoreNative.requestMediaTrash(Array.isArray(uris) ? uris.map(String) : []), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const requestMediaDelete = (uris = []) =>
  MediaStoreNative?.requestMediaDelete
    ? safeCall(() => MediaStoreNative.requestMediaDelete(Array.isArray(uris) ? uris.map(String) : []), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });

export const requestMediaWrite = (uris = []) =>
  MediaStoreNative?.requestMediaWrite
    ? safeCall(() => MediaStoreNative.requestMediaWrite(Array.isArray(uris) ? uris.map(String) : []), { ok: false, reason: "error" })
    : Promise.resolve({ ok: false, reason: "native_unavailable" });
