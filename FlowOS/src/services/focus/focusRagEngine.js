import { saveMemory } from "../ai/apiClient";
import { isOfflineOnlySync } from "../offline/core/offlineModeStore";
import { getCurrentNetworkState } from "../native/system/telemetry/contextService";
import {
  getFocusStoreSnapshot,
  getPackageLabel,
  markChunkSynced,
} from "./focusStore";

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "have", "your",
  "into", "about", "when", "then", "also", "very", "just", "will", "task",
]);

const tokenize = (text = "") =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

const bm25KeywordScore = (queryTokens, docTokens) => {
  if (!queryTokens.length || !docTokens.length) return 0;
  const freq = new Map();
  for (const t of docTokens) freq.set(t, (freq.get(t) || 0) + 1);
  const k1 = 1.2;
  const b = 0.75;
  const avgLen = 18;
  let score = 0;
  for (const qt of queryTokens) {
    const tf = freq.get(qt) || 0;
    if (tf > 0) {
      const denom = tf + k1 * (1 - b + b * (docTokens.length / avgLen));
      score += (tf * (k1 + 1)) / denom;
    }
  }
  return Math.min(1, score / Math.max(1, queryTokens.length * 1.1));
};

const recencyScore = (ts = Date.now(), halfLifeDays = 14) => {
  const ageDays = Math.max(0, (Date.now() - Number(ts || Date.now())) / 86400000);
  return Math.exp((-Math.LN2 * ageDays) / halfLifeDays);
};

/**
 * Pure local hybrid RAG retriever (BM25-style keyword + recency decay + importance).
 * Zero Gemini calls, zero network latency.
 */
export const retrieveFocusMemories = (query = "", { topK = 4 } = {}) => {
  const store = getFocusStoreSnapshot();
  const qTokens = tokenize(
    query || store.activeBlock?.title || store.goals.map((g) => g.title).join(" ")
  );
  const ranked = (store.memoryChunks || []).map((chunk) => {
    const docText = `${chunk.text} ${(chunk.tags || []).join(" ")} ${chunk.type}`;
    const kw = bm25KeywordScore(qTokens, tokenize(docText));
    const rec = recencyScore(chunk.createdAt, 14);
    const imp = Math.max(0.1, Math.min(1, Number(chunk.importance) || 0.5));
    const score = 0.55 * kw + 0.25 * rec + 0.20 * imp;
    return { ...chunk, score: Number(score.toFixed(3)) };
  });
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, topK);
};

/**
 * Compact (< 300 tokens) FocusMate context snippet for local nudges, voice companion,
 * and Insights preview.
 */
export const getFocusContextSnippet = ({ query = "", maxChars = 900 } = {}) => {
  const store = getFocusStoreSnapshot();
  const parts = [];
  if (store.activeBlock) {
    parts.push(`Active block: "${store.activeBlock.title}" (${store.activeBlock.status}, target ${store.activeBlock.plannedMin}m).`);
  }
  const topDistractors = Object.entries(store.habitProfile.topDistractors || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([pkg, cnt]) => `${getPackageLabel(pkg)}(${cnt})`);
  if (topDistractors.length) {
    parts.push(`Top distractors: ${topDistractors.join(", ")}.`);
  }
  parts.push(`Streak: ${store.habitProfile.currentStreak || 0}d, total focus: ${store.habitProfile.totalFocusMinutes || 0}m.`);
  const mems = retrieveFocusMemories(query, { topK: 4 });
  if (mems.length) {
    parts.push("Relevant notes: " + mems.map((m) => `- ${m.text}`).join(" "));
  }
  const joined = parts.join(" ");
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
};

/**
 * Optional deduplicated sync of habit/plan chunks to backend /api/memory.
 * Strictly skipped when syncToMemory is false, offline_only mode is on, or device is offline.
 */
export const syncPendingFocusMemories = async () => {
  const store = getFocusStoreSnapshot();
  if (!store.rules?.syncToMemory) return { ok: false, skipped: "sync_disabled" };
  if (isOfflineOnlySync()) return { ok: false, skipped: "offline_only" };
  try {
    const net = await getCurrentNetworkState();
    if (!net?.isOnline) return { ok: false, skipped: "no_network" };
  } catch {
    return { ok: false, skipped: "net_check_failed" };
  }
  const syncedSet = new Set(store.syncedKeys || []);
  const pending = (store.memoryChunks || [])
    .filter((c) => (c.type === "goal" || c.type === "pattern" || c.type === "reflection") && c.syncedKey && !syncedSet.has(c.syncedKey))
    .slice(0, 5);
  let synced = 0;
  for (const chunk of pending) {
    const apiType = chunk.type === "goal" ? "plan" : "habit";
    try {
      await saveMemory({ text: chunk.text, speaker: "owner", type: apiType });
      await markChunkSynced(chunk.syncedKey);
      synced++;
    } catch { /* retry next time */ }
  }
  return { ok: true, synced };
};
