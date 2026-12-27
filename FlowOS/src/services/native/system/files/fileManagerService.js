import {
  copyItem,
  createFile,
  createFolder,
  deleteItem,
  fileExists,
  hasStoragePermission,
  listFiles,
  moveItem,
  openStoragePermissionSettings,
  readFile,
  renameItem,
  scanMedia,
  searchFiles,
  statFile,
} from "./filesService";

export const STORAGE_ROOT = "/storage/emulated/0";
export const MAX_TEXT_BYTES = 2 * 1024 * 1024; // 2 MB cap for read/edit/append
export const MAX_UNDO_TEXT_BYTES = 256 * 1024; // 256 KB cap for undo snapshot

const SHORTCUTS = {
  downloads: "Download",
  download: "Download",
  documents: "Documents",
  document: "Documents",
  pictures: "Pictures",
  picture: "Pictures",
  dcim: "DCIM",
  music: "Music",
  movies: "Movies",
  root: "",
};

const BLOCKED_PREFIXES = [
  "/system",
  "/proc",
  "/dev",
  "/sys",
  "/data/data",
  "/data/user",
  "/storage/emulated/0/android/data",
  "/storage/emulated/0/android/obb",
];

const BINARY_EXTS = new Set([
  ".mp4", ".mkv", ".avi", ".mov", ".webm", ".3gp",
  ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".heic",
  ".pdf", ".apk", ".xapk", ".aab",
  ".zip", ".rar", ".7z", ".tar", ".gz",
  ".mp3", ".wav", ".m4a", ".flac", ".ogg", ".aac",
  ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".exe", ".so", ".bin", ".db", ".sqlite", ".wasm", ".onnx",
]);

export const formatFileSize = (rawBytes = 0) => {
  const bytes = Number(rawBytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const KB = 1024;
  const MB = KB * 1024;
  const GB = MB * 1024;
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`;
  if (bytes >= MB) return `${(bytes / MB).toFixed(bytes >= 100 * MB ? 0 : 1)} MB`;
  if (bytes >= KB) return `${(bytes / KB).toFixed(bytes >= 100 * KB ? 0 : 1)} KB`;
  return `${Math.round(bytes)} B`;
};

export const getExtension = (nameOrPath = "") => {
  const base = String(nameOrPath || "").split("/").pop() || "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
};

export const getBaseName = (filePath = "") =>
  String(filePath || "").replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || "";

export const getParentDir = (filePath = "") => {
  const clean = String(filePath || "").replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = clean.lastIndexOf("/");
  return idx > 0 ? clean.slice(0, idx) : STORAGE_ROOT;
};

export const isBinaryFileName = (nameOrPath = "") => BINARY_EXTS.has(getExtension(nameOrPath));

export const normalizeSafePath = (rawPath = "") => {
  const raw = String(rawPath || "").trim().replace(/\\/g, "/");
  if (!raw) return { ok: true, path: `${STORAGE_ROOT}/Download` };
  if (/(^|\/)\.\.(\/|$)/.test(raw)) {
    return { ok: false, reason: "path_traversal_blocked" };
  }
  let resolved = raw;
  if (!raw.startsWith("/")) {
    const first = raw.split("/")[0].toLowerCase();
    if (Object.prototype.hasOwnProperty.call(SHORTCUTS, first)) {
      const rest = raw.slice(first.length).replace(/^\/+/, "");
      const sub = SHORTCUTS[first];
      resolved = [STORAGE_ROOT, sub, rest].filter(Boolean).join("/");
    } else {
      resolved = `${STORAGE_ROOT}/${raw.replace(/^\/+/, "")}`;
    }
  }
  resolved = resolved.replace(/\/+/g, "/").replace(/(.)\/+$/, "$1");
  const lower = resolved.toLowerCase();
  if (
    lower === "/data" ||
    BLOCKED_PREFIXES.some((p) => lower === p || lower.startsWith(`${p}/`))
  ) {
    return { ok: false, reason: "protected_path_blocked" };
  }
  return { ok: true, path: resolved };
};

export const preserveExtension = (oldPath, rawNewName) => {
  const cleanNew = String(rawNewName || "").trim().replace(/[/\\]/g, "_");
  if (!cleanNew) return { name: "", extKept: false };
  const oldExt = getExtension(oldPath);
  const newExt = getExtension(cleanNew);
  if (oldExt && !newExt) {
    return { name: `${cleanNew}${oldExt}`, extKept: true };
  }
  return { name: cleanNew, extKept: false };
};

export const resolveUniquePath = async (desiredPath) => {
  const exists = await fileExists(desiredPath);
  if (!exists) return { path: desiredPath, collided: false };
  const dir = getParentDir(desiredPath);
  const base = getBaseName(desiredPath);
  const ext = getExtension(base);
  const stem = ext ? base.slice(0, base.length - ext.length) : base;
  for (let i = 1; i <= 99; i += 1) {
    const candidate = `${dir}/${stem} (${i})${ext}`;
    if (!(await fileExists(candidate))) return { path: candidate, collided: true };
  }
  return { path: `${dir}/${stem}_${Date.now()}${ext}`, collided: true };
};

export const ensureStorageReady = async () => {
  const perm = await hasStoragePermission();
  if (perm?.granted) return { ok: true };
  await openStoragePermissionSettings();
  return { ok: false, code: "NEEDS_STORAGE_PERMISSION", reason: "all_files_access_required" };
};

export const readTextFileSafe = async (rawPath) => {
  const safe = normalizeSafePath(rawPath);
  if (!safe.ok) return { ok: false, reason: safe.reason };
  if (isBinaryFileName(safe.path)) return { ok: false, reason: "binary_file_refused", path: safe.path };
  const info = await statFile(safe.path);
  if (!info?.ok || !info.exists) return { ok: false, reason: "file_not_found", path: safe.path };
  if (info.isDirectory) return { ok: false, reason: "is_directory", path: safe.path };
  if (Number(info.sizeBytes) > MAX_TEXT_BYTES) {
    return { ok: false, reason: "file_too_large_2mb", path: safe.path, sizeBytes: Number(info.sizeBytes) };
  }
  const res = await readFile(safe.path, "utf8");
  return res?.ok ? { ok: true, path: res.path || safe.path, content: String(res.content || ""), sizeBytes: Number(res.sizeBytes || info.sizeBytes || 0) } : { ok: false, reason: res?.reason || "read_failed", path: safe.path };
};

export const writeTextFileSafe = async (rawPath, content = "", { allowOverwrite = false } = {}) => {
  const safe = normalizeSafePath(rawPath);
  if (!safe.ok) return { ok: false, reason: safe.reason };
  if (isBinaryFileName(safe.path)) return { ok: false, reason: "binary_file_refused", path: safe.path };
  const byteEstimate = String(content || "").length;
  if (byteEstimate > MAX_TEXT_BYTES) return { ok: false, reason: "content_too_large_2mb", path: safe.path };
  const exists = await fileExists(safe.path);
  if (exists && !allowOverwrite) return { ok: false, exists: true, reason: "overwrite_confirm_required", path: safe.path };
  const res = await createFile(safe.path, String(content ?? ""));
  if (res?.ok) scanMedia(res.path || safe.path).catch(() => {});
  return res?.ok ? { ok: true, path: res.path || safe.path, sizeBytes: Number(res.sizeBytes) || byteEstimate } : { ok: false, reason: res?.reason || "write_failed", path: safe.path };
};

export const appendTextFileSafe = async (rawPath, textToAdd = "") => {
  const cleanAdd = String(textToAdd || "");
  if (!cleanAdd) return { ok: false, reason: "empty_text" };
  const exists = await fileExists(rawPath);
  if (!exists) return writeTextFileSafe(rawPath, cleanAdd, { allowOverwrite: true });
  const prev = await readTextFileSafe(rawPath);
  if (!prev.ok) return prev;
  const sep = prev.content.length > 0 && !prev.content.endsWith("\n") ? "\n" : "";
  const nextContent = `${prev.content}${sep}${cleanAdd}`;
  const written = await writeTextFileSafe(prev.path, nextContent, { allowOverwrite: true });
  return written.ok ? { ...written, previousContent: prev.content, addedLine: cleanAdd } : written;
};

export const editTextReplaceSafe = async (rawPath, findStr, replaceStr) => {
  if (!findStr) return { ok: false, reason: "missing_find_text" };
  const prev = await readTextFileSafe(rawPath);
  if (!prev.ok) return prev;
  if (!prev.content.includes(findStr)) return { ok: false, reason: "text_not_found", path: prev.path };
  const nextContent = prev.content.split(findStr).join(String(replaceStr ?? ""));
  const written = await writeTextFileSafe(prev.path, nextContent, { allowOverwrite: true });
  return written.ok ? { ...written, previousContent: prev.content, addedLine: `${findStr} → ${replaceStr}` } : written;
};

export const verifyDestinationSize = async (expectedBytes, destPath) => {
  const st = await statFile(destPath);
  if (!st?.ok || !st.exists) return { ok: false, reason: "dest_missing_after_copy" };
  const actual = Number(st.sizeBytes) || 0;
  if (Number(expectedBytes) > 0 && actual !== Number(expectedBytes)) {
    return { ok: false, reason: "size_mismatch", expected: Number(expectedBytes), actual };
  }
  return { ok: true, sizeBytes: actual };
};

export {
  copyItem,
  createFolder,
  deleteItem,
  fileExists,
  listFiles,
  moveItem,
  renameItem,
  scanMedia,
  searchFiles,
  statFile,
};
