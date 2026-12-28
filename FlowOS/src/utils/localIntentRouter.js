import { matchLocalFastPath } from "../services/actions/localFastPath";
import { matchOfflineExternalAction } from "../services/actions/offlineExternalActions";
import { matchOfflineFileIntent } from "./localFileIntent";
import { matchVoiceEmote } from "../avatar/emotes/casualEmoteMapper";
import { matchPostScreenFollowup } from "../services/autonomousAgent/autonomousContextBridge";
import { matchCallOutboundCommand } from "../services/calling/callAgentStateMachine";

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

const formatLocalTime = (hiOnly) => {
  const now = new Date();
  const h24 = now.getHours();
  const m = String(now.getMinutes()).padStart(2, "0");
  const period = h24 >= 12 ? (hiOnly ? "शाम" : "PM") : (hiOnly ? "सुबह" : "AM");
  const h12 = h24 % 12 || 12;
  return hiOnly ? `अभी ${h12} बजकर ${m} मिनट हुए हैं।` : `It is ${h12}:${m} ${period}.`;
};

const formatLocalDate = (hiOnly) => {
  const now = new Date();
  if (hiOnly) {
    const monthsHi = ["जनवरी", "फरवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];
    return `आज ${now.getDate()} ${monthsHi[now.getMonth()]} ${now.getFullYear()} है।`;
  }
  const label = now.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  return `Today is ${label}.`;
};

/**
 * Single consolidated deterministic local intent router (< 50ms, zero LLM/cloud calls).
 * Reuses localFastPath.js for Scroll/Volume/Brightness and adds common offline app/system/camera
 * plus instant greeting/identity/time/date replies.
 */
export const matchOfflineIntent = (transcript, voiceCaps = null) => {
  const t = norm(transcript);
  if (!t) return null;
  const hiOnly = Boolean(voiceCaps?.hasHi && !voiceCaps?.hasEn);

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

  // 2a. Zero-LLM high-frequency conversational turns (time / date / greetings / identity)
  const wordCount = t.split(" ").filter(Boolean).length;
  if (
    /^(?:hi|hello|hey|namaste|hi flow|hi flo|i flow|hey flow|hey flo|high floor|high flow|hello flow|oye flow|sun flow|good morning|good evening)$/.test(t) ||
    (wordCount <= 6 && /^(?:hi flow|hi flo|i flow|hey flow|hey flo|high floor|high flow)\b/.test(t) && !/\b(open|khol|time|date|scroll|file|folder|whats|who|tell)\b/.test(t))
  ) {
    return {
      action: null,
      reply: hiOnly ? "नमस्ते, मैं फ्लो ओएस हूँ। बताइए क्या मदद करूँ?" : "Hi, I am FlowOS. How can I help?",
      emotion: "happy",
    };
  }
  if (/\b(what is your name|what s your name|who are you|tell me (?:something )?about yourself|introduce yourself|tumhara naam|aapka naam|kaun ho|apna naam)\b/.test(t)) {
    return {
      action: null,
      reply: hiOnly
        ? "मैं फ्लो ओएस हूँ, आपका ऑफ़लाइन एआई वॉइस साथी।"
        : "I am FlowOS, your offline AI voice companion.",
      emotion: "happy",
    };
  }
  if (/\b(what time|time kya|kitne baje|kya time|current time|samay kya)\b/.test(t)) {
    return { action: null, reply: formatLocalTime(hiOnly), emotion: "focused" };
  }
  if (/\b(what is today.?s date|what date|aaj ki date|aaj kaun si tarikh|tarikh kya|today date)\b/.test(t)) {
    return { action: null, reply: formatLocalDate(hiOnly), emotion: "focused" };
  }

  // 2b. Offline Hinglish/English Jarvis file commands (zero Gemini)
  const fileHit = matchOfflineFileIntent(t);
  if (fileHit) return fileHit;

  // 2c. Zero-LLM avatar emotes & stunts ("left aankh maaro", "backflip maro", etc.)
  const emoteHit = matchVoiceEmote(transcript);
  if (emoteHit) {
    return {
      action: { type: "AVATAR_EMOTE", payload: { emote: emoteHit.emote, ...(emoteHit.side ? { side: emoteHit.side } : {}) } },
      reply: emoteHit.reply,
      emotion: "happy",
    };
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

  // 7. Play Store update all / search / WhatsApp offline draft parity + AI Calling + Screen Follow-up
  const postScreen = matchPostScreenFollowup(transcript);
  if (postScreen) {
    return { action: postScreen, reply: "Dekh raha hoon.", emotion: "focused" };
  }
  const outboundCall = matchCallOutboundCommand(transcript);
  if (outboundCall) {
    return {
      action: { type: "CALL_AGENT_OUTBOUND", payload: outboundCall },
      reply: `${outboundCall.contactQuery} ko call kar raha hoon.`,
      emotion: "focused",
    };
  }
  const extHit = matchOfflineExternalAction(transcript, { isOffline: true });
  if (extHit) {
    return {
      action: extHit.needsConfirmation ? null : { type: extHit.type, payload: extHit },
      externalAction: extHit,
      reply: extHit.reply,
      emotion: extHit.emotion || "focused",
    };
  }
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
