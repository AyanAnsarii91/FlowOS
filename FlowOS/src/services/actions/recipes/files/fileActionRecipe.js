import { setHudStatus } from "../../../hudBridge";
import {
  copyItem,
  createFile,
  createFolder,
  hasStoragePermission,
  listFiles,
  moveItem,
  openStoragePermissionSettings,
  renameItem,
  searchFiles,
} from "../../../native/system/filesService";

const setHud = (label, orbState = "thinking", autoClearMs = 0) => {
  setHudStatus(label, orbState, autoClearMs);
};

const finishHud = (label = "Done") => {
  setHudStatus(label, "listening", 2500);
};

/**
 * FILE_ACTION recipe: background file operations via FlowFileManagerModule.
 * Supports create_folder, create_file, rename, copy, move, list, search, and
 * safe delete (always pauses with waitingForConfirm=true for CONFIRM_ACTION).
 */
export const runFileActionRecipe = async (params = {}) => {
  const op = String(params.op || params.operation || "").trim().toLowerCase();
  const source = String(params.source || params.path || "").trim();
  const target = String(params.target || params.dest || params.newName || "").trim();
  const content = typeof params.content === "string" ? params.content : "";

  try {
    const perm = await hasStoragePermission();
    if (!perm?.granted) {
      await openStoragePermissionSettings();
      return {
        ok: false,
        code: "NEEDS_STORAGE_PERMISSION",
        context: { permission: "All Files Access", op },
      };
    }

    if (op === "delete") {
      if (!source) {
        return { ok: false, code: "FILE_NOT_FOUND", context: { op, source: "" } };
      }
      setHud("Confirm delete…", "idle", 4000);
      return {
        ok: true,
        waitingForConfirm: true,
        pendingType: "FILE_DELETE",
        code: "FILE_DELETE_CONFIRM_REQUIRED",
        context: { target: source, path: source },
      };
    }

    if (op === "create_folder") {
      const folderPath = source || target;
      if (!folderPath) return { ok: false, code: "FILE_ERROR", context: { op, reason: "missing_path" } };
      setHud("Creating folder…");
      const res = await createFolder(folderPath);
      finishHud(res?.ok ? "Done" : "Failed");
      return res?.ok
        ? { ok: true, code: "FOLDER_CREATED", context: { path: res.path || folderPath } }
        : { ok: false, code: "FILE_ERROR", context: { op, path: folderPath, reason: res?.reason || "mkdir_failed" } };
    }

    if (op === "create_file") {
      const filePath = source || target;
      if (!filePath) return { ok: false, code: "FILE_ERROR", context: { op, reason: "missing_path" } };
      setHud("Writing file…");
      const res = await createFile(filePath, content);
      finishHud(res?.ok ? "Done" : "Failed");
      return res?.ok
        ? { ok: true, code: "FILE_CREATED", context: { path: res.path || filePath, sizeBytes: res.sizeBytes || 0 } }
        : { ok: false, code: "FILE_ERROR", context: { op, path: filePath, reason: res?.reason || "write_failed" } };
    }

    if (op === "rename") {
      if (!source || !target) return { ok: false, code: "FILE_ERROR", context: { op, reason: "missing_source_or_target" } };
      setHud("Renaming…");
      const res = await renameItem(source, target);
      finishHud(res?.ok ? "Done" : "Failed");
      return res?.ok
        ? { ok: true, code: "FILE_RENAMED", context: { source, path: res.path, newName: target } }
        : { ok: false, code: "FILE_NOT_FOUND", context: { op, source, reason: res?.reason || "rename_failed" } };
    }

    if (op === "copy") {
      if (!source || !target) return { ok: false, code: "FILE_ERROR", context: { op, reason: "missing_source_or_target" } };
      setHud("Copying…");
      const res = await copyItem(source, target);
      finishHud(res?.ok ? "Done" : "Failed");
      return res?.ok
        ? { ok: true, code: "FILE_COPIED", context: { source, path: res.path || target } }
        : { ok: false, code: "FILE_NOT_FOUND", context: { op, source, reason: res?.reason || "copy_failed" } };
    }

    if (op === "move") {
      if (!source || !target) return { ok: false, code: "FILE_ERROR", context: { op, reason: "missing_source_or_target" } };
      setHud("Moving…");
      const res = await moveItem(source, target);
      finishHud(res?.ok ? "Done" : "Failed");
      return res?.ok
        ? { ok: true, code: "FILE_MOVED", context: { source, path: res.path || target } }
        : { ok: false, code: "FILE_NOT_FOUND", context: { op, source, reason: res?.reason || "move_failed" } };
    }

    if (op === "list") {
      const dir = source || "Downloads";
      setHud(`Scanning ${dir}…`);
      const res = await listFiles(dir);
      finishHud(res?.ok ? "Done" : "Failed");
      if (!res?.ok) {
        return { ok: false, code: "FILE_NOT_FOUND", context: { op, path: dir, reason: res?.reason || "list_failed" } };
      }
      const names = (res.items || []).slice(0, 8).map((i) => i.name);
      return { ok: true, code: "FILES_LISTED", context: { path: res.path || dir, count: (res.items || []).length, sample: names } };
    }

    if (op === "search") {
      const query = source || target;
      if (!query) return { ok: false, code: "FILE_ERROR", context: { op, reason: "missing_query" } };
      setHud(`Scanning for ${query}…`);
      const res = await searchFiles(query, { path: target && source ? target : "" });
      finishHud(res?.ok ? "Done" : "Failed");
      if (!res?.ok) {
        return { ok: false, code: "FILE_ERROR", context: { op, query, reason: res?.reason || "search_failed" } };
      }
      const matches = (res.results || []).slice(0, 5).map((i) => i.name);
      return {
        ok: true,
        code: "FILES_FOUND",
        context: { query, count: (res.results || []).length, matches },
      };
    }

    return { ok: false, code: "FILE_ERROR", context: { op: op || "unknown", reason: "unsupported_op" } };
  } catch (err) {
    finishHud("Failed");
    console.warn("[recipe:files] error:", err?.message || String(err));
    return { ok: false, code: "FILE_ERROR", context: { op, reason: err?.message || "unknown_error" } };
  }
};
