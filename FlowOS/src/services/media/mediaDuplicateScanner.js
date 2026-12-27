/**
 * Zero-LLM local duplicate media/file scanner.
 * Groups by exact byte size first, then compares fast partial base64 fingerprints
 * (head + tail + len) ONLY for same-size candidates <= 8 MB to protect 6 GB RAM.
 */
import { isSensitiveMediaItem } from "./mediaAliasAndMask";

export const MAX_HASH_FILE_BYTES = 8 * 1024 * 1024; // 8 MB RAM-safe cap for JS base64 read
const SLICE_LEN = 128;

const computePartialFingerprint = (b64 = "", sizeBytes = 0) => {
  const clean = String(b64 || "");
  if (!clean) return "";
  const head = clean.slice(0, SLICE_LEN);
  const tail = clean.length > SLICE_LEN ? clean.slice(-SLICE_LEN) : "";
  const midStart = Math.floor(clean.length / 2);
  const mid = clean.length > SLICE_LEN * 2 ? clean.slice(midStart, midStart + SLICE_LEN) : "";
  return `${sizeBytes}:${clean.length}:${head}:${mid}:${tail}`;
};

/**
 * Finds duplicate groups among file items [{ path, name, sizeBytes, isDirectory }].
 * Returns { ok, groups: [{ fingerprint, sizeBytes, items }], skippedLarge, scannedCount }.
 */
export const scanDuplicateMedia = async (items = [], { readBase64Fn = null, partialHashFn = null } = {}) => {
  const list = (Array.isArray(items) ? items : []).filter((it) => {
    if (!it || it.isDirectory || !it.path) return false;
    if (Number(it.sizeBytes) <= 0) return false;
    if (isSensitiveMediaItem(it)) return false;
    return true;
  });

  const bySize = new Map();
  for (const item of list) {
    const sz = Number(item.sizeBytes);
    if (!bySize.has(sz)) bySize.set(sz, []);
    bySize.get(sz).push(item);
  }

  let skippedLarge = 0;
  let scannedCount = 0;
  const groups = [];

  for (const [sz, bucket] of bySize.entries()) {
    if (bucket.length < 2) continue;
    const useNativeHash = typeof partialHashFn === "function";
    if (!useNativeHash && sz > MAX_HASH_FILE_BYTES) {
      skippedLarge += bucket.length;
      continue;
    }
    if (!useNativeHash && typeof readBase64Fn !== "function") {
      // Size-only fallback when no reader/hasher is provided
      groups.push({ fingerprint: `size:${sz}`, sizeBytes: sz, items: bucket, exactMatch: false });
      continue;
    }

    const byFp = new Map();
    for (const item of bucket) {
      scannedCount += 1;
      try {
        let fp = "";
        if (useNativeHash) {
          const hRes = await partialHashFn(item.path);
          if (hRes?.ok && hRes?.hash) fp = `sha256:${sz}:${hRes.hash}`;
        }
        if (!fp && typeof readBase64Fn === "function" && sz <= MAX_HASH_FILE_BYTES) {
          const res = await readBase64Fn(item.path, "base64");
          const content = typeof res === "string" ? res : res?.content || "";
          if (content) fp = computePartialFingerprint(content, sz);
        }
        if (!fp) continue;
        if (!byFp.has(fp)) byFp.set(fp, []);
        byFp.get(fp).push(item);
      } catch { /* skip unreadable */ }
    }

    for (const [fp, dupes] of byFp.entries()) {
      if (dupes.length >= 2) {
        groups.push({ fingerprint: fp, sizeBytes: sz, items: dupes, exactMatch: true });
      }
    }
  }

  return {
    ok: true,
    groups,
    duplicateFileCount: groups.reduce((acc, g) => acc + Math.max(0, g.items.length - 1), 0),
    skippedLarge,
    scannedCount,
  };
};
