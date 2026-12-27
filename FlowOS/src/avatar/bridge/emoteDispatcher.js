/**
 * Decoupled RN -> AvatarWebView emote & prefs bridge.
 * Zero useSessionStore imports so actionExecutor.js remains cycle-free!
 * Buffers one pending emote if triggered right before the Avatar tab mounts.
 */

const listeners = new Set();
let pendingEmote = null;
let latestPrefs = null;
let runtimeState = { enabled: true, prefs: null };

export const setAvatarRuntimeState = ({ enabled, prefs } = {}) => {
  if (typeof enabled === "boolean") runtimeState.enabled = enabled;
  if (prefs && typeof prefs === "object") runtimeState.prefs = { ...prefs };
};

export const runAvatarEmoteAction = (params = {}, options = {}) => {
  const isEnabled = options?.isAvatarEnabled !== undefined ? Boolean(options.isAvatarEnabled) : runtimeState.enabled;
  if (!isEnabled) {
    return { ok: false, narrate: true, message: "Avatar abhi off hai — Avatar Customization se on kar lo." };
  }
  const emote = String(params?.emote || params?.emoteId || "").trim().toLowerCase();
  if (!emote) return { ok: false, message: "Kaunsa emote chalana hai?" };
  const prefs = options?.avatarPrefs || runtimeState.prefs || latestPrefs || {};
  dispatchAvatarEmote(emote, { side: params?.side, physicsPreset: prefs.physicsPreset, speed: prefs.emoteSpeed });
  return { ok: true, message: `${emote.replace(/_/g, " ")} done.` };
};

export const subscribeAvatarCommands = (listener) => {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const dispatchAvatarEmote = (emoteId, opts = {}) => {
  const cmd = { type: "PLAY_EMOTE", emoteId: String(emoteId || "").toLowerCase(), opts, ts: Date.now() };
  if (listeners.size === 0) {
    pendingEmote = cmd;
    return false;
  }
  pendingEmote = null;
  listeners.forEach((fn) => {
    try { fn(cmd); } catch { /* ignore */ }
  });
  return true;
};

export const stopAvatarEmote = () => {
  pendingEmote = null;
  const cmd = { type: "STOP_EMOTE", ts: Date.now() };
  listeners.forEach((fn) => {
    try { fn(cmd); } catch { /* ignore */ }
  });
};

export const pushAvatarPrefs = (prefs) => {
  if (!prefs || typeof prefs !== "object") return;
  latestPrefs = { ...prefs };
  const cmd = { type: "SET_AVATAR_PREFS", prefs: latestPrefs, ts: Date.now() };
  listeners.forEach((fn) => {
    try { fn(cmd); } catch { /* ignore */ }
  });
};

export const consumePendingAvatarEmote = () => {
  if (!pendingEmote) return null;
  if (Date.now() - pendingEmote.ts > 15000) {
    pendingEmote = null;
    return null;
  }
  const cmd = pendingEmote;
  pendingEmote = null;
  return cmd;
};

export const getLatestAvatarPrefs = () => latestPrefs;
