/**
 * Deterministic offline/online external app action intents (Play Store & WhatsApp).
 * Pure JS + safe optional Linking/intent wrappers — ZERO useSessionStore imports!
 * Never fakes offline sends: drafts require explicit confirmation and honest offline messaging.
 */

const COMMON_PACKAGES = {
  whatsapp: "com.whatsapp",
  instagram: "com.instagram.android",
  youtube: "com.google.android.youtube",
  spotify: "com.spotify.music",
  chrome: "com.android.chrome",
  telegram: "org.telegram.messenger",
  maps: "com.google.android.apps.maps",
  gmail: "com.google.android.gm",
};

const norm = (s = "") =>
  String(s || "")
    .toLowerCase()
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Pure intent builder (unit-testable): matches Play Store search/updates/app page
 * and WhatsApp open/draft intents without LLM guessing.
 */
export const matchOfflineExternalAction = (transcript = "", { isOffline = true } = {}) => {
  const t = norm(transcript);
  if (!t) return null;

  // --- PLAY STORE ---
  if (/\b(?:play\s*store|playstore)\b/.test(t) || /\b(?:app\s+updates?|update\s+all\s+apps?)\b/.test(t)) {
    if (/\b(?:update|updates|my\s+apps|sab\s+update)\b/.test(t)) {
      return {
        type: "PLAYSTORE_EXTERNAL",
        op: "updates",
        url: "market://search?q=updates",
        packageName: "com.android.vending",
        needsConfirmation: false,
        reply: isOffline
          ? "Opened Play Store updates; internet is needed to download updates."
          : "Opening Play Store updates.",
        emotion: "focused",
      };
    }
    const searchMatch = t.match(/\b(?:search|find|install|download|dhoondho)\s+([a-z0-9 ]+?)(?:\s+(?:on|in|from|par|pe)\s+play\s*store)?$/i);
    if (searchMatch?.[1] && !/^(?:play\s*store|app|apps)$/.test(searchMatch[1].trim())) {
      const q = searchMatch[1].replace(/\b(app|on|in|from)\b/g, "").trim();
      const pkg = COMMON_PACKAGES[q.toLowerCase()];
      return {
        type: "PLAYSTORE_EXTERNAL",
        op: pkg ? "app_page" : "search",
        query: q,
        url: pkg ? `market://details?id=${pkg}` : `market://search?q=${encodeURIComponent(q)}`,
        packageName: "com.android.vending",
        needsConfirmation: false,
        reply: isOffline
          ? `Opened ${q} in Play Store; connect to internet to download it.`
          : `Searching ${q} on Play Store.`,
        emotion: "focused",
      };
    }
    return {
      type: "PLAYSTORE_EXTERNAL",
      op: "open",
      url: "market://search?q=",
      packageName: "com.android.vending",
      needsConfirmation: false,
      reply: "Opening Play Store.",
      emotion: "focused",
    };
  }

  // --- WHATSAPP DRAFT / OPEN ---
  if (/\b(?:whatsapp|whats\s+app)\b/.test(t)) {
    const draftMatch =
      t.match(/whatsapp\s+(?:pe|par|mein|me|message|msg|send|bhej)\s+(?:send|bhej|likh|type)?\s*(?:karo|kar\s*do)?\s*(.+)$/i) ||
      t.match(/\b(?:send|message|msg|bhej)\s+(.+?)\s+(?:on|via|pe|par)\s+whatsapp\b/i);
    const body = String(draftMatch?.[1] || "")
      .replace(/\b(?:send|bhej|karo|kar\s*do|message|msg)\b/g, "")
      .trim();
    if (body && body.length >= 2 && !/^(?:open|khol|kholo)$/.test(body)) {
      return {
        type: "WHATSAPP_DRAFT",
        op: "draft",
        text: body,
        url: `whatsapp://send?text=${encodeURIComponent(body)}`,
        packageName: "com.whatsapp",
        needsConfirmation: true, // Always require explicit confirmation before launching send draft!
        reply: isOffline
          ? "Message draft is ready in WhatsApp; it will send once you're back online. Auto-tap Send needs Accessibility permission."
          : "Draft ready in WhatsApp. Confirm to open and send.",
        emotion: "curious",
      };
    }
  }

  return null;
};

/**
 * Safely opens a deep-link URL via an injected Linking-compatible opener
 * (keeps module pure and crash-safe when contacts/native helpers are absent).
 */
export const launchExternalAction = async (intent, { openUrlFn = null, confirmed = false } = {}) => {
  if (!intent || !intent.url) return { ok: false, reason: "invalid_intent" };
  if (intent.needsConfirmation && !confirmed) {
    return { ok: false, waitingForConfirm: true, reply: intent.reply, reason: "confirmation_required" };
  }
  if (typeof openUrlFn !== "function") {
    return { ok: false, reason: "opener_unavailable", reply: intent.reply };
  }
  try {
    await openUrlFn(intent.url);
    return { ok: true, url: intent.url, reply: intent.reply };
  } catch (err) {
    return { ok: false, reason: err?.message || "open_failed", reply: intent.reply };
  }
};
