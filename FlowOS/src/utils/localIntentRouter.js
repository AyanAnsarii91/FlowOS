import { matchLocalFastPath } from "../services/actions/localFastPath";

const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const APP_ALIASES = [
  { re: /\b(?:whatsapp|whats app)\b/i, appName: "WhatsApp", packageName: "com.whatsapp" },
  { re: /\b(?:instagram|insta)\b/i, appName: "Instagram", packageName: "com.instagram.android" },
  { re: /\b(?:youtube|yt)\b/i, appName: "YouTube", packageName: "com.google.android.youtube" },
  { re: /\b(?:spotify)\b/i, appName: "Spotify", packageName: "com.spotify.music" },
  { re: /\b(?:play\s*store|playstore)\b/i, appName: "Play Store", packageName: "com.android.vending" },
  { re: /\b(?:chrome|browser)\b/i, appName: "Chrome", packageName: "com.android.chrome" },
  { re: /\b(?:maps|google maps)\b/i, appName: "Maps", packageName: "com.google.android.apps.maps" },
  { re: /\b(?:settings|setting)\b/i, appName: "Settings", packageName: "com.android.settings" },
  { re: /\b(?:telegram)\b/i, appName: "Telegram", packageName: "org.telegram.messenger" },
];

const CLOUD_ONLY_RE = /\b(weather|mausam|news|stock|score|match|search web|google pe|online search)\b/i;

/**
 * Single consolidated deterministic local intent router (< 50ms, zero LLM/cloud calls).
 * Reuses localFastPath.js for Scroll/Volume/Brightness and adds common offline app/system/camera actions.
 */
export const matchOfflineIntent = (transcript) => {
  const t = norm(transcript);
  if (!t) return null;

  // 1. Reuse existing fast-path for scroll / volume / brightness
  const fast = matchLocalFastPath(transcript);
  if (fast) {
    return {
      action: fast,
      reply: fast.type === "SCROLL" ? `Scroll ${fast.payload?.direction || ""} kar diya.` : "Done.",
      emotion: "focused",
    };
  }

  // 2. Stop / silence
  if (/^(?:stop|pause|chup|quiet|ruko|shant|band karo)$/.test(t)) {
    return { action: { type: "STOP_SPEECH", payload: {} }, reply: "", emotion: "neutral" };
  }

  // 3. Return to FlowOS / navigation
  if (/\b(return to flow|open flow|flowos khol|wapas aa ja|apna app khol)\b/.test(t)) {
    return { action: { type: "RETURN_TO_FLOW", payload: {} }, reply: "FlowOS khol raha hoon.", emotion: "happy" };
  }
  if (/^(?:back|go back|back jao|peeche|piche)$/.test(t)) {
    return { action: { type: "SYSTEM_ACTION", payload: { action: "BACK" } }, reply: "Back ja raha hoon.", emotion: "focused" };
  }
  if (/^(?:home|go home|home screen|home jao)$/.test(t)) {
    return { action: { type: "SYSTEM_ACTION", payload: { action: "HOME" } }, reply: "Home screen par ja raha hoon.", emotion: "focused" };
  }
  if (/\b(recents|recent apps)\b/.test(t)) {
    return { action: { type: "SYSTEM_ACTION", payload: { action: "RECENTS" } }, reply: "Recent apps khol raha hoon.", emotion: "focused" };
  }

  // 4. Camera controls (local, zero cloud)
  if (/\b(camera flip|flip camera|switch camera|front camera|back camera)\b/.test(t)) {
    const facing = /\bfront\b/.test(t) ? "front" : /\bback\b/.test(t) ? "back" : undefined;
    return {
      action: { type: "CAMERA_ACTION", payload: facing ? { op: "flip", facing } : { op: "flip" } },
      reply: facing ? `${facing} camera switch kar raha hoon.` : "Camera flip kar raha hoon.",
      emotion: "focused",
    };
  }
  if (/\b(camera band|stop camera|close camera)\b/.test(t)) {
    return { action: { type: "CAMERA_ACTION", payload: { op: "stop" } }, reply: "Camera band kar raha hoon.", emotion: "focused" };
  }
  if (/\b(camera khol|open camera|start camera)\b/.test(t)) {
    return { action: { type: "CAMERA_ACTION", payload: { op: "start" } }, reply: "Camera khol raha hoon.", emotion: "focused" };
  }

  // 5. Instagram reels scroll
  if (/\b(reels?\s+scroll|next\s+reel|agla\s+reel|scroll\s+reel)\b/.test(t)) {
    return { action: { type: "INSTAGRAM_ACTION", payload: { op: "reels_next" } }, reply: "Agli reel par ja raha hoon.", emotion: "focused" };
  }

  // 6. Media controls
  if (/^(?:play|resume|music play|gaana chalao)$/.test(t)) {
    return { action: { type: "MEDIA_CONTROL", payload: { command: "PLAY" } }, reply: "Play kar raha hoon.", emotion: "focused" };
  }
  if (/^(?:pause music|music pause|gaana roko)$/.test(t)) {
    return { action: { type: "MEDIA_CONTROL", payload: { command: "PAUSE" } }, reply: "Pause kar raha hoon.", emotion: "focused" };
  }
  if (/^(?:next song|next track|agla gaana)$/.test(t)) {
    return { action: { type: "MEDIA_CONTROL", payload: { command: "NEXT" } }, reply: "Next song laga raha hoon.", emotion: "focused" };
  }
  if (/^(?:previous song|prev song|pichla gaana)$/.test(t)) {
    return { action: { type: "MEDIA_CONTROL", payload: { command: "PREVIOUS" } }, reply: "Previous song laga raha hoon.", emotion: "focused" };
  }

  // 7. Play Store update all
  if (/\b(play\s*store|playstore)\b/.test(t) && /\b(update all|sab update|update karo)\b/.test(t)) {
    return { action: { type: "PLAYSTORE_UPDATE_ALL", payload: {} }, reply: "Play Store updates check kar raha hoon.", emotion: "focused" };
  }

  // 8. Open common apps ("WhatsApp kholo", "open YouTube", etc.)
  if (/\b(open|khol|kholo|chalao|launch)\b/.test(t) && !/\b(send|bhej|call|message|msg|install|download)\b/.test(t)) {
    for (const entry of APP_ALIASES) {
      if (entry.re.test(t)) {
        return {
          action: { type: "OPEN_APP", payload: { appName: entry.appName, packageName: entry.packageName } },
          reply: `${entry.appName} khol raha hoon.`,
          emotion: "focused",
        };
      }
    }
  }

  // 9. Honest offline reply for obviously cloud-only live web queries
  if (CLOUD_ONLY_RE.test(t)) {
    return {
      cloudOnly: true,
      action: null,
      reply: "Main abhi offline hoon, live web data ke liye internet ya Cloud mode on karein.",
      emotion: "empathetic",
    };
  }

  return null;
};

/** Backward-compatible helper name for any existing caller. */
export const tryLocalFastPath = async (transcript) => {
  const hit = matchOfflineIntent(transcript);
  if (!hit) return { matched: false };
  return { matched: true, action: hit.action?.type || "CLOUD_ONLY", payload: hit.action?.payload || {}, reply: hit.reply };
};
