/**
 * Trash-first soft-delete, undo restore & bulk-delete safety gates.
 * Pure injectable deps so both Android runtime and pure-Node tests run identically.
 */

export const TRASH_DIR = "/storage/emulated/0/Download/.FlowOS_Trash";

const baseOf = (p = "") => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || "";
const parentOf = (p = "") => {
  const clean = String(p || "").replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = clean.lastIndexOf("/");
  return idx > 0 ? clean.slice(0, idx) : "/storage/emulated/0";
};

/**
 * Deterministic confirmation gate for single permanent delete vs bulk (> 1 item) deletes.
 * Single soft-trash still returns clear metadata; permanent & bulk ALWAYS require confirmation.
 */
export const requiresBulkDeleteConfirm = (targets = [], { permanent = false } = {}) => {
  const list = (Array.isArray(targets) ? targets : [targets])
    .map((t) => (typeof t === "string" ? t.trim() : String(t?.path || t?.name || "").trim()))
    .filter(Boolean);
  if (list.length === 0) {
    return { needsConfirm: false, count: 0, sampleNames: [], prompt: "" };
  }
  const sampleNames = list.slice(0, 3).map(baseOf);
  const preview = sampleNames.join(", ") + (list.length > 3 ? ` +${list.length - 3} more` : "");
  if (list.length > 1) {
    return {
      needsConfirm: true,
      isBulk: true,
      permanent: Boolean(permanent),
      count: list.length,
      sampleNames,
      prompt: permanent
        ? `${list.length} files (${preview}) permanently delete karne se pehle confirm karein.`
        : `${list.length} files (${preview}) Trash mein bhejne se pehle confirm karein.`,
    };
  }
  return {
    needsConfirm: Boolean(permanent),
    isBulk: false,
    permanent: Boolean(permanent),
    count: 1,
    sampleNames,
    prompt: permanent
      ? `${sampleNames[0]} permanently delete karne se pehle confirm karein.`
      : `${sampleNames[0]} Trash mein bhej diya.`,
  };
};

/**
 * Moves a file/folder into app-local .FlowOS_Trash for instant zero-rebuild undo.
 */
export const moveToTrash = async (srcPath, deps = {}) => {
  const cleanSrc = String(srcPath || "").trim();
  if (!cleanSrc) return { ok: false, reason: "missing_source" };
  if (cleanSrc.toLowerCase().includes("/.flowos_trash/")) {
    return { ok: false, reason: "already_in_trash" };
  }
  const {
    createFolderFn,
    moveItemFn,
    resolveUniquePathFn,
    nowMs = Date.now(),
  } = deps;
  if (typeof createFolderFn !== "function" || typeof moveItemFn !== "function") {
    return { ok: false, reason: "trash_deps_unavailable" };
  }
  try {
    await createFolderFn(TRASH_DIR);
    const name = baseOf(cleanSrc);
    const desired = `${TRASH_DIR}/${nowMs}_${name}`;
    const target = typeof resolveUniquePathFn === "function"
      ? (await resolveUniquePathFn(desired)).path
      : desired;
    const res = await moveItemFn(cleanSrc, target);
    if (!res?.ok) return { ok: false, reason: res?.reason || "trash_move_failed" };
    return {
      ok: true,
      originalPath: cleanSrc,
      trashedPath: res.path || target,
      name,
    };
  } catch (err) {
    return { ok: false, reason: err?.message || "trash_error" };
  }
};

/**
 * Restores a previously trashed file/folder back to its original parent folder (collision-safe).
 */
export const restoreFromTrash = async ({ trashedPath, originalPath } = {}, deps = {}) => {
  const cleanTrashed = String(trashedPath || "").trim();
  const cleanOrig = String(originalPath || "").trim();
  if (!cleanTrashed || !cleanOrig) return { ok: false, reason: "missing_trash_paths" };
  const { createFolderFn, moveItemFn, resolveUniquePathFn } = deps;
  if (typeof moveItemFn !== "function") return { ok: false, reason: "trash_deps_unavailable" };
  try {
    if (typeof createFolderFn === "function") {
      await createFolderFn(parentOf(cleanOrig)).catch(() => {});
    }
    const target = typeof resolveUniquePathFn === "function"
      ? (await resolveUniquePathFn(cleanOrig)).path
      : cleanOrig;
    const res = await moveItemFn(cleanTrashed, target);
    if (!res?.ok) return { ok: false, reason: res?.reason || "restore_failed" };
    return { ok: true, restoredPath: res.path || target, name: baseOf(res.path || target) };
  } catch (err) {
    return { ok: false, reason: err?.message || "restore_error" };
  }
};
