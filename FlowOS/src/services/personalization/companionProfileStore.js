/**
 * Single-screen Companion Personalization Store (replaces repetitive 18-step quiz!).
 * Persists atomically to local storage FIRST, reconciles backend by updatedAt,
 * and NEVER clobbers a completed local profile with an empty/stale server response.
 */

export const COMPANION_PROFILE_KEY = "flowos-companion-profile-v1";

export const DEFAULT_COMPANION_PROFILE = {
  displayName: "",
  languageStyle: "hinglish", // "hinglish" | "english" | "auto"
  defaultDepth: "adaptive", // "concise" | "adaptive" | "detailed"
  tone: "warm_peer", // "warm_peer" | "calm_mentor" | "sharp_minimal"
  interests: ["AI/ML", "Coding"],
  goals: "",
  proactiveLevel: "balanced", // "off" | "subtle" | "balanced"
  quietHours: { enabled: false, startHour: 23, endHour: 7 },
  onboardingCompleted: false,
  profileVersion: 1,
  updatedAt: 0,
};

let storageAdapter = null;
let cachedProfile = { ...DEFAULT_COMPANION_PROFILE };
let hydrated = false;

const getStorage = () => {
  if (storageAdapter) return storageAdapter;
  try {
    const mod = require("@react-native-async-storage/async-storage");
    storageAdapter = mod?.default || mod;
  } catch {
    storageAdapter = {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
    };
  }
  return storageAdapter;
};

export const configureCompanionStorage = (adapter) => {
  storageAdapter = adapter || null;
  hydrated = false;
};

const normalizeProfile = (raw = {}) => ({
  ...DEFAULT_COMPANION_PROFILE,
  ...(raw && typeof raw === "object" ? raw : {}),
  interests: Array.isArray(raw?.interests)
    ? raw.interests.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 10)
    : [...DEFAULT_COMPANION_PROFILE.interests],
  quietHours: {
    ...DEFAULT_COMPANION_PROFILE.quietHours,
    ...(raw?.quietHours && typeof raw.quietHours === "object" ? raw.quietHours : {}),
  },
  onboardingCompleted: Boolean(raw?.onboardingCompleted),
  profileVersion: 1,
  updatedAt: Number(raw?.updatedAt) || 0,
});

export const getCompanionProfileSync = () => ({
  ...cachedProfile,
  interests: [...cachedProfile.interests],
  quietHours: { ...cachedProfile.quietHours },
});

export const hydrateCompanionProfile = async ({ remoteFetchFn = null, force = false } = {}) => {
  if (hydrated && !force) return getCompanionProfileSync();
  try {
    const raw = await getStorage().getItem(COMPANION_PROFILE_KEY);
    if (raw) cachedProfile = normalizeProfile(JSON.parse(raw));
  } catch { /* keep defaults */ }

  // Reconcile remote ONLY if remote is genuinely newer & non-empty (never clobber local completed profile!)
  if (typeof remoteFetchFn === "function") {
    try {
      const remote = await remoteFetchFn();
      const remoteUpdated = Number(remote?.updatedAt) || 0;
      const remoteCompleted = Boolean(remote?.onboardingCompleted);
      if (
        remote &&
        remoteUpdated > (Number(cachedProfile.updatedAt) || 0) &&
        !(cachedProfile.onboardingCompleted && !remoteCompleted)
      ) {
        cachedProfile = normalizeProfile(remote);
        await getStorage().setItem(COMPANION_PROFILE_KEY, JSON.stringify(cachedProfile));
      }
    } catch { /* offline or error — local wins */ }
  }
  hydrated = true;
  return getCompanionProfileSync();
};

export const saveCompanionProfile = async (patch = {}, { remoteSaveFn = null, nowMs = Date.now() } = {}) => {
  const next = normalizeProfile({
    ...cachedProfile,
    ...patch,
    quietHours: {
      ...cachedProfile.quietHours,
      ...(patch?.quietHours || {}),
    },
    onboardingCompleted: true,
    updatedAt: nowMs,
  });
  cachedProfile = next;
  await getStorage().setItem(COMPANION_PROFILE_KEY, JSON.stringify(next));

  let synced = false;
  if (typeof remoteSaveFn === "function") {
    try {
      await remoteSaveFn(next);
      synced = true;
    } catch { /* local save still succeeds */ }
  }
  return { ok: true, synced, profile: getCompanionProfileSync() };
};

export const resetCompanionProfile = async () => {
  cachedProfile = { ...DEFAULT_COMPANION_PROFILE, updatedAt: Date.now() };
  try { await getStorage().removeItem(COMPANION_PROFILE_KEY); } catch { /* safe ignore */ }
  return getCompanionProfileSync();
};

export const shouldAutoPromptPersonalization = (profile = cachedProfile) =>
  !Boolean(profile?.onboardingCompleted);

export const isProactiveAllowedByProfile = (profile = cachedProfile, hour24 = new Date().getHours()) => {
  if (!profile || profile.proactiveLevel === "off") return false;
  const qh = profile.quietHours;
  if (qh?.enabled) {
    const start = Number(qh.startHour) || 23;
    const end = Number(qh.endHour) || 7;
    if (start > end ? (hour24 >= start || hour24 < end) : (hour24 >= start && hour24 < end)) {
      return false;
    }
  }
  return true;
};
