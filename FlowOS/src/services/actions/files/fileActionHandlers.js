import {
  MAX_UNDO_TEXT_BYTES,
  appendTextFileSafe,
  copyItem,
  createFolder,
  deleteItem,
  editTextReplaceSafe,
  ensureStorageReady,
  fileExists,
  formatFileSize,
  getBaseName,
  getParentDir,
  listFiles,
  moveItem,
  normalizeSafePath,
  preserveExtension,
  readTextFileSafe,
  renameItem,
  resolveUniquePath,
  scanMedia,
  searchFiles,
  statFile,
  verifyDestinationSize,
  writeTextFileSafe,
} from "../../native/system/files/fileManagerService";
import { emitFileHud } from "./fileHudBus";
import { computePartialHash, readFile } from "../../native/system/files/filesService";
import { moveToTrash, requiresBulkDeleteConfirm, restoreFromTrash } from "../../media/mediaTrashService";
import { scanDuplicateMedia } from "../../media/mediaDuplicateScanner";
import {
  getLastTargetFile,
  pickResultByIndex,
  popUndoEntry,
  pushUndoEntry,
  setLastResults,
  setLastTargetFile,
} from "./fileSessionMemory";

const friendlyErr = (reason = "") => {
  const map = {
    path_traversal_blocked: "Unsafe '..' path blocked.",
    protected_path_blocked: "System / Android app data folder is protected.",
    binary_file_refused: "Cannot read or edit binary/media files as text.",
    file_too_large_2mb: "File is over 2 MB text edit limit.",
    content_too_large_2mb: "Text content exceeds 2 MB limit.",
    file_not_found: "File not found.",
    is_directory: "Target is a folder, not a text file.",
    text_not_found: "Text to replace was not found.",
  };
  return map[reason] || reason || "File operation failed.";
};

const resolveSourceItem = async (params = {}) => {
  if (params.targetIndex != null || params.index != null) {
    const picked = pickResultByIndex(params.targetIndex ?? params.index);
    if (picked) return { ok: true, item: picked };
    return { ok: false, reason: "index_out_of_range" };
  }
  const raw = String(params.source || params.path || "").trim();
  if (!raw || /^(?:it|this|that|ise|usko|isko|same)$/i.test(raw)) {
    const last = getLastTargetFile();
    if (last?.path) return { ok: true, item: last };
    return { ok: false, reason: "missing_source" };
  }
  const direct = normalizeSafePath(raw);
  if (!direct.ok) return { ok: false, reason: direct.reason };
  const st = await statFile(direct.path);
  if (st?.ok && st.exists) return { ok: true, item: st };

  // Fuzzy search fallback in Downloads/Documents if bare filename given
  if (!raw.includes("/")) {
    const sRes = await searchFiles(raw, { path: "", maxResults: 6 });
    const hits = sRes?.ok ? sRes.results || [] : [];
    if (hits.length === 1) return { ok: true, item: hits[0] };
    if (hits.length > 1) {
      setLastResults(hits);
      const preview = hits.slice(0, 3).map((h, i) => `${i + 1} ${h.name}`).join(", ");
      emitFileHud({
        mode: "results",
        title: `${hits.length} matches`,
        subtitle: "Say a number or tap a card",
        items: hits,
      }, 15000);
      return {
        ok: false,
        ambiguous: true,
        items: hits,
        message: `${hits.length} files mile — ${preview}. Kaunsi?`,
      };
    }
  }
  return { ok: false, reason: "file_not_found" };
};

const runUndo = async () => {
  const entry = popUndoEntry();
  if (!entry) {
    emitFileHud({ mode: "error", title: "Nothing to undo", subtitle: "Undo stack is empty" }, 3500);
    return { ok: false, code: "FILE_ERROR", message: "Undo karne ke liye kuch nahi hai." };
  }
  if (entry.type === "rename") {
    const res = await renameItem(entry.currentPath, entry.oldName);
    if (res?.ok) {
      emitFileHud({ mode: "reverted", title: "Rename undone", oldName: getBaseName(entry.currentPath), newName: entry.oldName }, 4500);
      return { ok: true, code: "FILE_RENAMED", message: `Wapas ${entry.oldName} kar diya.` };
    }
  }
  if (entry.type === "move") {
    const res = await moveItem(entry.currentPath, entry.oldPath);
    if (res?.ok) {
      emitFileHud({ mode: "reverted", title: "Move undone", oldName: getBaseName(entry.currentPath), newName: getBaseName(entry.oldPath) }, 4500);
      return { ok: true, code: "FILE_MOVED", message: `Wapas purani jagah rakh diya.` };
    }
  }
  if (entry.type === "trash" && entry.trashedPath && entry.originalPath) {
    const res = await restoreFromTrash(entry, { createFolderFn: createFolder, moveItemFn: moveItem, resolveUniquePathFn: resolveUniquePath });
    if (res?.ok) {
      emitFileHud({ mode: "reverted", title: "Restored from Trash", subtitle: res.name }, 4500);
      return { ok: true, code: "FILE_MOVED", message: `${res.name} Trash se wapas restore kar diya.` };
    }
  }
  if (entry.type === "text" && typeof entry.previousContent === "string") {
    const res = await writeTextFileSafe(entry.path, entry.previousContent, { allowOverwrite: true });
    if (res?.ok) {
      emitFileHud({ mode: "reverted", title: "Edit undone", subtitle: getBaseName(entry.path) }, 4500);
      return { ok: true, code: "FILE_CREATED", message: `${getBaseName(entry.path)} wapas restore kar diya.` };
    }
  }
  emitFileHud({ mode: "error", title: "Undo failed", subtitle: "Target file changed" }, 4000);
  return { ok: false, code: "FILE_ERROR", message: "Undo nahi ho paya." };
};

export const confirmPendingFileAction = async (pending) => {
  if (!pending) return { ok: false, message: "No pending file action." };
  if (pending.type === "FILE_BULK_DELETE" && Array.isArray(pending.paths) && pending.paths.length > 0) {
    let okCount = 0;
    for (const p of pending.paths) {
      const r = pending.permanent
        ? await deleteItem(p)
        : await moveToTrash(p, { createFolderFn: createFolder, moveItemFn: moveItem, resolveUniquePathFn: resolveUniquePath });
      if (r?.ok) {
        okCount += 1;
        if (!pending.permanent && r.trashedPath) pushUndoEntry({ type: "trash", trashedPath: r.trashedPath, originalPath: p });
      }
    }
    emitFileHud({ mode: okCount ? "reverted" : "error", title: pending.permanent ? `Deleted ${okCount}` : `Trashed ${okCount}`, subtitle: `${okCount}/${pending.paths.length} items` }, 4500);
    return { ok: okCount > 0, code: "FILE_DELETED", message: `${okCount}/${pending.paths.length} items ${pending.permanent ? "permanently delete" : "Trash mein move"} ho gaye.` };
  }
  if (pending.type === "FILE_DELETE" && pending.path) {
    const isPerm = Boolean(pending.permanent);
    const delRes = isPerm
      ? await deleteItem(pending.path)
      : await moveToTrash(pending.path, { createFolderFn: createFolder, moveItemFn: moveItem, resolveUniquePathFn: resolveUniquePath });
    if (delRes?.ok) {
      if (!isPerm && delRes.trashedPath) {
        pushUndoEntry({ type: "trash", trashedPath: delRes.trashedPath, originalPath: pending.path });
      }
      emitFileHud({ mode: "reverted", title: isPerm ? "Deleted" : "Moved to Trash", subtitle: getBaseName(pending.path), canUndo: !isPerm, undoLabel: "Undo delete" }, 5500);
      return { ok: true, code: "FILE_DELETED", context: { path: pending.path, trashed: !isPerm }, message: isPerm ? `${getBaseName(pending.path)} permanently delete kar diya.` : `${getBaseName(pending.path)} Trash mein bhej diya. Undo bol sakte ho.` };
    }
    emitFileHud({ mode: "error", title: "Delete failed", subtitle: delRes?.reason || "error" }, 4000);
    return { ok: false, code: "FILE_ERROR", message: "Delete nahi ho paya." };
  }
  if (pending.type === "FILE_OVERWRITE" && pending.path) {
    const res = await writeTextFileSafe(pending.path, pending.content || "", { allowOverwrite: true });
    if (res?.ok) {
      emitFileHud({ mode: "editing", title: "Overwritten", subtitle: getBaseName(pending.path), diffText: String(pending.content || "").slice(0, 120) }, 5000);
      return { ok: true, code: "FILE_CREATED", message: `${getBaseName(pending.path)} overwrite kar diya.` };
    }
    return { ok: false, code: "FILE_ERROR", message: "Overwrite fail ho gaya." };
  }
  return { ok: false, message: "Unsupported pending file action." };
};

export const runFileActionHandler = async (params = {}) => {
  const op = String(params.op || params.operation || "").trim().toLowerCase();
  const ready = await ensureStorageReady();
  if (!ready.ok) {
    emitFileHud({ mode: "error", title: "Permission needed", subtitle: "Grant All Files Access", needsPermission: true }, 7000);
    return { ok: false, code: "NEEDS_STORAGE_PERMISSION", context: { op, permission: "All Files Access" }, message: "All Files Access permission chahiye — settings khol di hain." };
  }

  try {
    if (op === "undo") return await runUndo();

    if (op === "select_index") {
      const picked = pickResultByIndex(params.targetIndex ?? params.index ?? 1);
      if (!picked) return { ok: false, code: "FILE_NOT_FOUND", message: "Yeh number list mein nahi hai." };
      emitFileHud({ mode: "results", title: "Selected", subtitle: `${picked.name} · ${formatFileSize(picked.sizeBytes)}`, items: [picked] }, 6000);
      return { ok: true, code: "FILES_FOUND", message: `${picked.name} select kiya (${formatFileSize(picked.sizeBytes)}).` };
    }

    if (op === "list") {
      const norm = normalizeSafePath(params.source || params.path || "Downloads");
      if (!norm.ok) { emitFileHud({ mode: "error", title: "Blocked path", subtitle: friendlyErr(norm.reason) }, 4500); return { ok: false, code: "FILE_ERROR", message: friendlyErr(norm.reason) }; }
      emitFileHud({ mode: "scanning", title: getBaseName(norm.path) || "Storage", subtitle: "Scanning files…" });
      const res = await listFiles(norm.path);
      if (!res?.ok) { emitFileHud({ mode: "error", title: "Folder missing", subtitle: getBaseName(norm.path) }, 4000); return { ok: false, code: "FILE_NOT_FOUND", message: "Folder nahi mila." }; }
      const items = res.items || [];
      setLastResults(items);
      emitFileHud({ mode: "results", title: `${items.length} items`, subtitle: getBaseName(norm.path), items: items.slice(0, 8) }, 14000);
      return { ok: true, code: "FILES_LISTED", context: { path: res.path, count: items.length, sample: items.slice(0, 5).map((i) => i.name) }, message: `${getBaseName(norm.path)} mein ${items.length} items mile.` };
    }

    if (op === "search") {
      const q = String(params.source || params.query || "").trim();
      if (!q) return { ok: false, code: "FILE_ERROR", message: "Kaunsi file dhoondhni hai?" };
      emitFileHud({ mode: "scanning", title: `Searching "${q}"`, subtitle: "Looking across storage…" });
      const res = await searchFiles(q, { path: "", maxResults: 12 });
      const hits = res?.ok ? res.results || [] : [];
      setLastResults(hits);
      emitFileHud({ mode: hits.length ? "results" : "error", title: `${hits.length} found`, subtitle: q, items: hits.slice(0, 8) }, 14000);
      return { ok: hits.length > 0, code: "FILES_FOUND", context: { query: q, count: hits.length, matches: hits.slice(0, 5).map((i) => i.name) }, message: hits.length ? `${hits.length} files mile — ${hits.slice(0, 3).map((h, i) => `${i + 1} ${h.name}`).join(", ")}.` : `"${q}" naam ki file nahi mili.` };
    }

    if (op === "stat") {
      const src = await resolveSourceItem(params);
      if (!src.ok) return src.ambiguous ? src : { ok: false, code: "FILE_NOT_FOUND", message: friendlyErr(src.reason) };
      const st = await statFile(src.item.path);
      if (!st?.ok || !st.exists) return { ok: false, code: "FILE_NOT_FOUND", message: "File nahi mili." };
      setLastTargetFile(st);
      const sz = formatFileSize(st.sizeBytes);
      emitFileHud({ mode: "results", title: st.name, subtitle: `${sz} · ${st.isDirectory ? "Folder" : "File"}`, items: [st] }, 7000);
      return { ok: true, code: "FILES_LISTED", message: `${st.name} ka size ${sz} hai.` };
    }

    if (op === "create_folder") {
      const norm = normalizeSafePath(params.source || params.target || params.path);
      if (!norm.ok) { emitFileHud({ mode: "error", title: "Blocked", subtitle: friendlyErr(norm.reason) }, 4500); return { ok: false, code: "FILE_ERROR", message: friendlyErr(norm.reason) }; }
      const res = await createFolder(norm.path);
      emitFileHud({ mode: res?.ok ? "renamed" : "error", title: res?.ok ? "Folder created" : "Create failed", oldName: "", newName: getBaseName(norm.path) }, 4000);
      return res?.ok ? { ok: true, code: "FOLDER_CREATED", context: { path: res.path }, message: `${getBaseName(norm.path)} folder bana diya.` } : { ok: false, code: "FILE_ERROR", message: "Folder nahi ban paya." };
    }

    if (op === "rename") {
      const src = await resolveSourceItem(params);
      if (!src.ok) return src.ambiguous ? src : { ok: false, code: "FILE_NOT_FOUND", message: friendlyErr(src.reason) };
      const oldName = getBaseName(src.item.path);
      const { name: keptName, extKept } = preserveExtension(src.item.path, params.target || params.newName);
      if (!keptName) return { ok: false, code: "FILE_ERROR", message: "Naya naam batayein." };
      const candidate = `${getParentDir(src.item.path)}/${keptName}`;
      const uniq = await resolveUniquePath(candidate);
      const finalName = getBaseName(uniq.path);
      const res = await renameItem(src.item.path, finalName);
      if (!res?.ok) { emitFileHud({ mode: "error", title: "Rename failed", subtitle: oldName }, 4000); return { ok: false, code: "FILE_ERROR", message: "Rename nahi ho paya." }; }
      pushUndoEntry({ type: "rename", currentPath: res.path, oldName });
      setLastTargetFile({ ...src.item, name: finalName, path: res.path });
      emitFileHud({ mode: "renamed", title: "Renamed", oldName, newName: finalName, extKept, canUndo: true, undoLabel: "Undo rename" }, 8000);
      return { ok: true, code: "FILE_RENAMED", context: { source: oldName, path: res.path, newName: finalName }, message: `${oldName} ko ${finalName} kar diya${extKept ? " (extension safe rakha)" : ""}. Undo bol sakte ho.` };
    }

    if (op === "copy" || op === "move") {
      const src = await resolveSourceItem(params);
      if (!src.ok) return src.ambiguous ? src : { ok: false, code: "FILE_NOT_FOUND", message: friendlyErr(src.reason) };
      const destNorm = normalizeSafePath(params.target || params.dest || "Documents");
      if (!destNorm.ok) { emitFileHud({ mode: "error", title: "Blocked path", subtitle: friendlyErr(destNorm.reason) }, 4500); return { ok: false, code: "FILE_ERROR", message: friendlyErr(destNorm.reason) }; }
      const destInfo = await statFile(destNorm.path);
      const baseDest = destInfo?.isDirectory || !getBaseName(destNorm.path).includes(".")
        ? `${destNorm.path}/${getBaseName(src.item.path)}`
        : destNorm.path;
      const uniq = await resolveUniquePath(baseDest);
      const srcLabel = getBaseName(src.item.path);
      const dstLabel = getBaseName(getParentDir(uniq.path));
      emitFileHud({ mode: "transferring", title: op === "copy" ? "Copying…" : "Moving…", source: srcLabel, target: dstLabel, subtitle: "Transferring & verifying…" });
      const res = op === "copy" ? await copyItem(src.item.path, uniq.path) : await moveItem(src.item.path, uniq.path);
      if (!res?.ok) { emitFileHud({ mode: "error", title: `${op} failed`, subtitle: srcLabel }, 4500); return { ok: false, code: "FILE_ERROR", message: `${op} fail ho gaya.` }; }
      if (!src.item.isDirectory) {
        const ver = await verifyDestinationSize(src.item.sizeBytes, res.path || uniq.path);
        if (!ver.ok) { emitFileHud({ mode: "error", title: "Verify failed", subtitle: ver.reason }, 5000); return { ok: false, code: "FILE_ERROR", message: "Copy size verify nahi hua." }; }
      }
      if (op === "move") pushUndoEntry({ type: "move", currentPath: res.path || uniq.path, oldPath: src.item.path });
      setLastTargetFile({ ...src.item, name: getBaseName(uniq.path), path: res.path || uniq.path });
      emitFileHud({ mode: "renamed", title: op === "copy" ? "Copied & verified" : "Moved & verified", oldName: srcLabel, newName: `${dstLabel}/${getBaseName(uniq.path)}`, canUndo: op === "move", undoLabel: "Undo move" }, 8000);
      return { ok: true, code: op === "copy" ? "FILE_COPIED" : "FILE_MOVED", context: { source: src.item.path, path: res.path || uniq.path }, message: `${srcLabel} ${op === "copy" ? "copy" : "move"} ho gaya${uniq.collided ? " (naye naam se saved)" : ""}.` };
    }

    if (op === "read") {
      const src = await resolveSourceItem(params);
      if (!src.ok) return src.ambiguous ? src : { ok: false, code: "FILE_NOT_FOUND", message: friendlyErr(src.reason) };
      const res = await readTextFileSafe(src.item.path);
      if (!res.ok) { emitFileHud({ mode: "error", title: "Cannot read", subtitle: friendlyErr(res.reason) }, 5000); return { ok: false, code: "FILE_ERROR", message: friendlyErr(res.reason) }; }
      setLastTargetFile(src.item);
      emitFileHud({ mode: "editing", title: getBaseName(res.path), subtitle: `${formatFileSize(res.sizeBytes)} preview`, diffText: res.content.slice(0, 180) }, 12000);
      return { ok: true, code: "FILES_LISTED", message: res.content.slice(0, 140) || "File khaali hai." };
    }

    if (op === "create_file") {
      const norm = normalizeSafePath(params.source || params.path || params.target);
      if (!norm.ok) { emitFileHud({ mode: "error", title: "Blocked", subtitle: friendlyErr(norm.reason) }, 4500); return { ok: false, code: "FILE_ERROR", message: friendlyErr(norm.reason) }; }
      const content = String(params.content || "");
      if ((await fileExists(norm.path)) && !params.overwrite) {
        emitFileHud({ mode: "confirm_required", title: "Overwrite file?", subtitle: getBaseName(norm.path), pendingType: "FILE_OVERWRITE", pendingPath: norm.path }, 15000);
        return { ok: true, waitingForConfirm: true, pendingType: "FILE_OVERWRITE", code: "FILE_OVERWRITE_CONFIRM_REQUIRED", context: { path: norm.path, content }, message: `${getBaseName(norm.path)} pehle se hai — overwrite karein?` };
      }
      const res = await writeTextFileSafe(norm.path, content, { allowOverwrite: Boolean(params.overwrite) });
      if (!res.ok) { emitFileHud({ mode: "error", title: "Write failed", subtitle: friendlyErr(res.reason) }, 4500); return { ok: false, code: "FILE_ERROR", message: friendlyErr(res.reason) }; }
      emitFileHud({ mode: "editing", title: "File created", subtitle: getBaseName(res.path), diffText: content.slice(0, 120) }, 6000);
      return { ok: true, code: "FILE_CREATED", context: { path: res.path }, message: `${getBaseName(res.path)} bana diya.` };
    }

    if (op === "append" || op === "edit") {
      const src = await resolveSourceItem(params);
      if (!src.ok) return src.ambiguous ? src : { ok: false, code: "FILE_NOT_FOUND", message: friendlyErr(src.reason) };
      const res = op === "append"
        ? await appendTextFileSafe(src.item.path, params.content || params.target || "")
        : await editTextReplaceSafe(src.item.path, params.find || "", params.replace ?? params.content ?? "");
      if (!res.ok) { emitFileHud({ mode: "error", title: "Edit refused", subtitle: friendlyErr(res.reason) }, 5000); return { ok: false, code: "FILE_ERROR", message: friendlyErr(res.reason) }; }
      if (typeof res.previousContent === "string" && res.previousContent.length <= MAX_UNDO_TEXT_BYTES) {
        pushUndoEntry({ type: "text", path: res.path, previousContent: res.previousContent });
      }
      setLastTargetFile({ ...src.item, path: res.path });
      emitFileHud({ mode: "editing", title: `${getBaseName(res.path)} updated`, subtitle: op === "append" ? "Line added" : "Replaced", diffText: `+ ${res.addedLine || ""}`.slice(0, 140), canUndo: true, undoLabel: "Undo edit" }, 8000);
      return { ok: true, code: "FILE_CREATED", message: `${getBaseName(res.path)} update ho gaya. Undo bol sakte ho.` };
    }

    if (op === "find_duplicates") {
      const norm = normalizeSafePath(params.source || params.path || "Downloads");
      if (!norm.ok) return { ok: false, code: "FILE_ERROR", message: friendlyErr(norm.reason) };
      emitFileHud({ mode: "scanning", title: "Duplicate scan", subtitle: getBaseName(norm.path) });
      const listed = await listFiles(norm.path);
      const scan = await scanDuplicateMedia(listed?.items || [], { readBase64Fn: readFile, partialHashFn: computePartialHash });
      const msg = scan.duplicateFileCount > 0
        ? `${scan.groups.length} duplicate groups mile (${scan.duplicateFileCount} extra files).`
        : "Koi duplicate file nahi mili.";
      emitFileHud({ mode: "results", title: `${scan.duplicateFileCount} dupes`, subtitle: getBaseName(norm.path), items: scan.groups.flatMap((g) => g.items).slice(0, 8) }, 12000);
      return { ok: true, code: "FILES_FOUND", context: { groups: scan.groups.length, duplicateFileCount: scan.duplicateFileCount, skippedLarge: scan.skippedLarge }, message: msg };
    }

    if (op === "delete" || op === "permanent_delete") {
      const permanent = op === "permanent_delete" || Boolean(params.permanent);
      if (Array.isArray(params.targets) && params.targets.length > 1) {
        const safePaths = params.targets.map((p) => normalizeSafePath(p)).filter((r) => r.ok).map((r) => r.path);
        const gate = requiresBulkDeleteConfirm(safePaths, { permanent });
        emitFileHud({ mode: "confirm_required", title: `${gate.count} items`, subtitle: gate.sampleNames.join(", "), pendingType: "FILE_BULK_DELETE" }, 20000);
        return { ok: true, waitingForConfirm: true, pendingType: "FILE_BULK_DELETE", context: { paths: safePaths, permanent, count: gate.count }, code: "FILE_DELETE_CONFIRM_REQUIRED", message: gate.prompt };
      }
      const src = await resolveSourceItem(params);
      if (!src.ok) return src.ambiguous ? src : { ok: false, code: "FILE_NOT_FOUND", message: friendlyErr(src.reason) };
      const gate = requiresBulkDeleteConfirm([src.item.path], { permanent });
      if (!permanent) {
        const tr = await moveToTrash(src.item.path, { createFolderFn: createFolder, moveItemFn: moveItem, resolveUniquePathFn: resolveUniquePath });
        if (!tr.ok) return { ok: false, code: "FILE_ERROR", message: "Trash mein move nahi ho paya." };
        pushUndoEntry({ type: "trash", trashedPath: tr.trashedPath, originalPath: src.item.path });
        emitFileHud({ mode: "reverted", title: "Moved to Trash", subtitle: getBaseName(src.item.path), canUndo: true, undoLabel: "Undo delete" }, 6500);
        return { ok: true, code: "FILE_DELETED", context: { path: src.item.path, trashed: true }, message: `${getBaseName(src.item.path)} Trash mein bhej diya. Undo bol sakte ho.` };
      }
      emitFileHud({ mode: "confirm_required", title: "Delete permanently?", subtitle: getBaseName(src.item.path), pendingType: "FILE_DELETE", pendingPath: src.item.path }, 20000);
      return { ok: true, waitingForConfirm: true, pendingType: "FILE_DELETE", permanent: true, code: "FILE_DELETE_CONFIRM_REQUIRED", context: { target: src.item.path, path: src.item.path, permanent: true }, message: gate.prompt };
    }

    if (op === "scan_media") {
      const src = await resolveSourceItem(params);
      const target = src.ok ? src.item.path : normalizeSafePath(params.source || "Downloads").path;
      await scanMedia(target);
      return { ok: true, code: "FILES_LISTED", message: "Gallery scan trigger kar diya." };
    }

    return { ok: false, code: "FILE_ERROR", message: "Yeh file command supported nahi hai." };
  } catch (err) {
    emitFileHud({ mode: "error", title: "File error", subtitle: err?.message || "unknown" }, 4500);
    return { ok: false, code: "FILE_ERROR", message: err?.message || "File error." };
  }
};
