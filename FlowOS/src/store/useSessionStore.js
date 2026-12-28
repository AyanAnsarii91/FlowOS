import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { askAssistant, askAssistantAudio, deleteMemory, fetchMemories, requestProactiveCheckIn, saveMemory } from "../services/ai/apiClient";
import { loadCalendarContext } from "../services/context/calendarContext";
import { isOfflineOnlySync } from "../services/offline/core/offlineModeStore";
import { speakLocalOffline } from "../services/offline/voice/localTtsService";
import { getFocusStoreSnapshot } from "../services/focus/focusStore";
import { speakReply, stopSpeaking } from "../services/audio/speechService";
import { executeDeviceAction } from "../services/actions/actionExecutor";
import { tryLocalFastPath } from "../utils/localIntentRouter";
import { DEFAULT_CHARACTER_ID } from "../avatar/characters";

const DEFAULT_DURATION_SECONDS = 30 * 60;
const DEFAULT_AWAKE_WINDOW_MS = 7 * 1000;
const MAX_TIMELINE_EVENTS = 30;
const CONFLICT_REGEX = /conflict|overlap|clash|already have|busy|cricket|movie/i;

const formatShortTime = (value = new Date()) =>
  new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const createEvent = (type, summary) => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  type,
  summary,
  timestamp: formatShortTime(),
});

const normalizeMemory = (doc) => ({
  id: doc._id || doc.id,
  type: doc.type || "note",
  speaker: doc.speaker || "owner",
  text: doc.text || "",
  timestamp: doc.createdAt ? formatShortTime(doc.createdAt) : doc.timestamp || "Now",
});

const INITIAL_EVENTS = [
  createEvent("system", "Ambient engine armed — awaiting session."),
  createEvent("audio", "Audio routed to phone mic (no earbuds active)."),
];

export const useSessionStore = create(
  persist(
    (set, get) => {
      const extendAwake = () => ({
        isAwake: true,
        awakeUntil: Date.now() + (get().awakeWindowMs || DEFAULT_AWAKE_WINDOW_MS),
      });

      const dispatchSpokenReply = async (reply, transcript = "", audioBase64 = null) => {
        const isConflict = CONFLICT_REGEX.test(reply);
        const logText = transcript ? `"${transcript.slice(0, 28)}" → ${reply}` : reply;

        set((s) => ({
          ...extendAwake(),
          isThinking: false,
          isSpeaking: true,
          lastInteractionAt: Date.now(),
          recentReplies: [reply, ...s.recentReplies].slice(0, 5),
          orbState: isConflict ? "alert" : "speaking",
          timelineEvents: [createEvent(isConflict ? "alert" : "memory", logText), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS),
        }));

        await speakReply(reply, {
          audioBase64,
          onStart: () => set({ isSpeaking: true }),
          onDone: () => set((s) => ({ ...extendAwake(), isSpeaking: false, orbState: s.isActive ? "listening" : "idle" })),
          onError: () => set((s) => ({ isSpeaking: false, orbState: s.isActive ? "listening" : "idle" })),
        });
      };

      return {
        // Persisted profile & preferences
        userName: "",
        companionName: "Flow",
        personalContext: "",
        hasCompletedSetup: false,
        sessionDuration: DEFAULT_DURATION_SECONDS,
        mediaDucking: true,
        selectedCharacterId: DEFAULT_CHARACTER_ID,
        leanCoreMode: true,
        avatarEnabled: false,
        focusMateEnabled: false,
        palmShareEnabled: false,
        autoSendExplicitMessage: true,
        voiceOutputMode: "cloud_neural", // "cloud_neural" | "local_sherpa"
        isDeveloper: false,
        callingPrefs: {
          enabled: false,
          inboundMode: "ask_first",
          autoAttendAfterSec: 0,
          confirmBeforeDial: true,
          introTemplate: "Hello, namaste! Main Ayan ka assistant bol raha hoon.",
          tone: "warm",
          language: "hinglish",
          speakerphoneBridge: true,
          maxCallDurationSec: 120,
          vipAlwaysAsk: [],
        },
        avatarPrefs: {
          flirtyLevel: "subtle", // "off" | "subtle" | "playful"
          idleEnergy: "alive", // "calm" | "alive" | "energetic"
          autoEmoteOnReply: true,
          physicsPreset: "realistic", // "realistic" | "anime_snappy"
          favoriteEmotes: ["wave", "wink_left", "salute", "jump", "backflip", "dance_groove"],
          emoteSpeed: 1.0,
        },

        // Runtime session, wake & voice state
        isActive: false,
        isAwake: false,
        awakeUntil: 0,
        awakeWindowMs: DEFAULT_AWAKE_WINDOW_MS,
        timeRemaining: DEFAULT_DURATION_SECONDS,
        orbState: "idle",
        earbudsConnected: false,
  audioInputSource: "phone", // "phone" | "buds" | "wired"
        micPermissionStatus: "undetermined",
        isRecording: false,
        isThinking: false,
        isSpeaking: false,
        lastInteractionAt: Date.now(),
        recentReplies: [],
        assistantError: null,
        timelineEvents: INITIAL_EVENTS,

        // Live memory state
        memoryItems: [],
        isLoadingMemories: false,
        memoryError: null,

        setSessionDuration: (minutes) => {
          const seconds = minutes * 60;
          set((s) => ({ sessionDuration: seconds, timeRemaining: s.isActive ? s.timeRemaining : seconds }));
        },
        setMicPermissionStatus: (status) => set({ micPermissionStatus: status }),
        setRecordingState: (isRecording) => set({ isRecording }),
        setSelectedCharacterId: (id) => set({ selectedCharacterId: id || DEFAULT_CHARACTER_ID }),
        setOrbState: (orbState) => set({ orbState }),
        setAwakeWindowMs: (ms) =>
          set({ awakeWindowMs: Math.max(5000, Math.min(30000, Number(ms) || DEFAULT_AWAKE_WINDOW_MS)) }),
        toggleMediaDucking: () => set((s) => ({ mediaDucking: !s.mediaDucking })),
        setVoiceOutputMode: (mode) =>
          set({ voiceOutputMode: mode === "local_sherpa" ? "local_sherpa" : "cloud_neural" }),
        setIsDeveloper: (flag) => set({ isDeveloper: Boolean(flag) }),
        setCallingPrefs: (patch) =>
          set((s) => ({ callingPrefs: { ...(s.callingPrefs || {}), ...(patch || {}) } })),
        setAvatarPrefs: (patch) =>
          set((s) => ({ avatarPrefs: { ...(s.avatarPrefs || {}), ...(patch || {}) } })),
        toggleFavoriteEmote: (emoteId) =>
          set((s) => {
            const cur = Array.isArray(s.avatarPrefs?.favoriteEmotes) ? s.avatarPrefs.favoriteEmotes : [];
            const id = String(emoteId || "").toLowerCase();
            if (!id) return s;
            const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
            return { avatarPrefs: { ...(s.avatarPrefs || {}), favoriteEmotes: next } };
          }),
        setLeanCoreMode: (enabled) =>
          set((s) => {
            const on = Boolean(enabled);
            return on
              ? { leanCoreMode: true, avatarEnabled: false, focusMateEnabled: false, palmShareEnabled: false }
              : { leanCoreMode: false, avatarEnabled: s.avatarEnabled, focusMateEnabled: s.focusMateEnabled, palmShareEnabled: s.palmShareEnabled };
          }),
        setFeatureFlag: (key, value) =>
          set((s) => {
            const allowed = new Set(["avatarEnabled", "focusMateEnabled", "palmShareEnabled", "autoSendExplicitMessage"]);
            if (!allowed.has(key)) return s;
            const nextVal = Boolean(value);
            const patch = { [key]: nextVal };
            if (nextVal && (key === "avatarEnabled" || key === "focusMateEnabled" || key === "palmShareEnabled")) {
              patch.leanCoreMode = false;
            }
            return patch;
          }),
        wakeNow: () => set({ ...extendAwake(), lastInteractionAt: Date.now(), orbState: "listening" }),

        syncAwakeState: () => {
          const { isAwake, awakeUntil } = get();
          if (isAwake && Date.now() > awakeUntil) {
            set({ isAwake: false, awakeUntil: 0 });
          }
        },

        startSession: () => {
          const duration = get().sessionDuration;
          set((s) => ({ isActive: true, isAwake: false, awakeUntil: 0, timeRemaining: duration, orbState: "idle", isThinking: false, assistantError: null, timelineEvents: [createEvent("session", `${Math.round(duration / 60)}m ambient wake-word loop started.`), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS) }));
        },
        endSession: (reason = "Session ended by user.") => {
          stopSpeaking();
          set((s) => ({ isActive: false, isAwake: false, awakeUntil: 0, isRecording: false, isThinking: false, isSpeaking: false, timeRemaining: get().sessionDuration, orbState: "idle", timelineEvents: [createEvent("session", reason), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS) }));
        },

        tickTimer: () => {
          const { isActive, timeRemaining, endSession, syncAwakeState } = get();
          if (!isActive) return;
          syncAwakeState();
          if (timeRemaining <= 1) {
            endSession("Session completed automatically.");
            return;
          }
          set({ timeRemaining: timeRemaining - 1 });
        },

        setAudioInputSource: (source, reason = "route_change") =>
          set((s) => {
            const normalized = source === "buds" || source === "wired" ? source : "phone";
            const nextEarbuds = normalized === "buds" || normalized === "wired";
            if (s.audioInputSource === normalized && s.earbudsConnected === nextEarbuds && s.audioInputSourceReason === reason) return s;
            console.log(`[audio:ui] source=${normalized} reason=${reason}`);
            return { audioInputSource: normalized, earbudsConnected: nextEarbuds, audioInputSourceReason: reason };
          }),
        toggleEarbuds: () =>
          set((s) => {
            const nextEarbuds = !s.earbudsConnected;
            const nextSource = nextEarbuds ? "buds" : "phone";
            console.log(`[audio:ui] source=${nextSource} reason=manual_toggle`);
            return {
              earbudsConnected: nextEarbuds,
              audioInputSource: nextSource,
              audioInputSourceReason: "manual_toggle",
              timelineEvents: [createEvent("audio", nextEarbuds ? "Bluetooth earbuds selected." : "Switched to phone mic."), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS),
            };
          }),

        simulateAlert: () =>
          set((s) => ({
            orbState: "alert",
            timelineEvents: [createEvent("alert", "Conflict: Cricket at 4 PM overlaps movie plan."), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS),
          })),

        handleAssistantCheck: async (text, speaker = "owner") => {
          set({ assistantError: null, isThinking: true });
          try {
            const calendarContext = await loadCalendarContext(18);
            const res = await askAssistant({ text, calendarContext, speaker });
            const reply = String(res?.reply || "SILENT").trim();
            if (res?.silent || reply.toUpperCase() === "SILENT") {
              set((s) => ({ isThinking: false, orbState: s.isAwake ? "listening" : "idle" }));
              return { ok: true, silent: true, reply: "SILENT" };
            }
            let finalReply = reply;
            let replyAudio = res?.audioBase64 || null;
            if (res?.action) {
              const actionResult = await executeDeviceAction(res.action);
              if (actionResult && actionResult.ok === false && actionResult.message) {
                finalReply = actionResult.message;
                replyAudio = null;
              }
            }
            await dispatchSpokenReply(finalReply, "", replyAudio);
            return { ok: true, silent: false, reply: finalReply, action: res?.action || null };
          } catch (error) {
            const msg = error?.message || "Assistant check failed.";
            set({ assistantError: msg, isThinking: false, isSpeaking: false });
            return { ok: false, error: msg };
          }
        },

        handleAssistantAudioCheck: async (audioUri, speaker = "owner") => {
          if (!audioUri) { console.log("[AudioDiag] SKIPPED (reason: empty_file)"); return { ok: false, error: "No audio captured." }; }
          const awakeNow = Date.now() < get().awakeUntil;
          console.log(`[AudioDiag] UPLOADED → /api/assistant/audio | speaker=${speaker} | isAwake=${awakeNow}`);
          set({ assistantError: null, isThinking: true });
          try {
            const res = await askAssistantAudio(audioUri, speaker, awakeNow);
            const reply = String(res?.reply || "SILENT").trim();
            const transcript = String(res?.transcript || "").trim();
            if (res?.wokeUp) set(extendAwake());

            const fast = await tryLocalFastPath(transcript);
            if (fast.matched) {
              set((s) => ({ isThinking: false, isSpeaking: false, orbState: s.isAwake ? "listening" : "idle" }));
              return { ok: true, silent: true, transcript, action: fast.action };
            }
            if (!transcript || res?.silent || reply.toUpperCase() === "SILENT") {
              set((s) => ({ isThinking: false, orbState: s.isAwake ? "listening" : "idle" }));
              return { ok: true, silent: true, wokeUp: Boolean(res?.wokeUp), transcript, reply: "SILENT" };
            }
            let finalReply = reply;
            let replyAudio = res?.audioBase64 || null;
            if (res?.action) {
              const actionResult = await executeDeviceAction(res.action);
              if (actionResult && actionResult.ok === false && actionResult.message) {
                finalReply = actionResult.message;
                replyAudio = null; // Speak honest fallback via expo-speech
              }
            }
            await dispatchSpokenReply(finalReply, transcript, replyAudio);
            return { ok: true, silent: false, wokeUp: Boolean(res?.wokeUp), transcript, reply: finalReply, action: res?.action || null };
          } catch (error) {
            const msg = error?.message || "Voice request failed.";
            set({ assistantError: msg, isThinking: false, isSpeaking: false });
            return { ok: false, error: msg };
          }
        },

        handleProactiveCheckIn: async () => {
          const { isActive, isSpeaking, isThinking, recentReplies } = get();
          if (!isActive || isSpeaking || isThinking) return { ok: true, silent: true };
          if (isOfflineOnlySync()) {
            const h = new Date().getHours();
            const greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
            const activeBlock = getFocusStoreSnapshot().activeBlock;
            const localReply = activeBlock
              ? `${greet}! Your focus block "${activeBlock.title}" is running. Stay locked in.`
              : `${greet}! I'm running offline and ready whenever you need me.`;
            try { await speakLocalOffline(localReply, { emotion: "happy" }); } catch { /* non-fatal */ }
            return { ok: true, silent: false, offline: true, reply: localReply };
          }
          try {
            const calendarContext = await loadCalendarContext(18);
            const res = await requestProactiveCheckIn({ recentReplies, calendarContext });
            const reply = String(res?.reply || "SILENT").trim();
            if (res?.silent || reply.toUpperCase() === "SILENT") return { ok: true, silent: true };
            await dispatchSpokenReply(reply, "Proactive", res?.audioBase64 || null);
            return { ok: true, silent: false, reply };
          } catch (error) {
            return { ok: false, error: error?.message || "Proactive check-in failed." };
          }
        },

        loadMemories: async () => {
          set({ isLoadingMemories: true, memoryError: null });
          try {
            const res = await fetchMemories({ limit: 50 });
            const items = Array.isArray(res?.data) ? res.data.map(normalizeMemory) : [];
            set({ memoryItems: items, isLoadingMemories: false });
            return { ok: true, count: items.length };
          } catch (error) {
            const msg = error?.message || "Unable to load memories from backend.";
            set({ isLoadingMemories: false, memoryError: msg });
            return { ok: false, error: msg };
          }
        },
        addMemory: async ({ text, type = "note", speaker = "owner" }) => {
          set({ memoryError: null });
          try {
            const res = await saveMemory({ text, type, speaker });
            if (!res?.data) return { ok: false, error: "Unexpected response from server." };
            const normalized = normalizeMemory(res.data);
            set((s) => ({ memoryItems: [normalized, ...s.memoryItems], timelineEvents: [createEvent("memory", `Saved ${type}: "${text.slice(0, 36)}"`), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS) }));
            return { ok: true, data: normalized };
          } catch (error) {
            const msg = error?.message || "Failed to save memory.";
            set({ memoryError: msg });
            return { ok: false, error: msg };
          }
        },
        removeMemory: async (id) => {
          set({ memoryError: null });
          try {
            await deleteMemory(id);
            set((s) => ({ memoryItems: s.memoryItems.filter((item) => item.id !== id), timelineEvents: [createEvent("memory", "Deleted a memory chunk."), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS) }));
            return { ok: true };
          } catch (error) {
            const msg = error?.message || "Failed to delete memory.";
            set({ memoryError: msg });
            return { ok: false, error: msg };
          }
        },
        savePersonalContext: async (text) => {
          const cleaned = String(text || "").trim();
          set({ personalContext: cleaned, memoryError: null });
          if (!cleaned) return { ok: true, synced: false };
          try {
            const res = await saveMemory({ text: `Core Context: ${cleaned}`, type: "preference", speaker: "owner" });
            if (res?.data) {
              const normalized = normalizeMemory(res.data);
              set((s) => ({ memoryItems: [normalized, ...s.memoryItems], timelineEvents: [createEvent("memory", "Synced Core Context to RAG memory."), ...s.timelineEvents].slice(0, MAX_TIMELINE_EVENTS) }));
            }
            return { ok: true, synced: true };
          } catch (error) {
            const msg = error?.message || "Saved locally; backend sync failed.";
            set({ memoryError: msg });
            return { ok: false, synced: false, error: msg };
          }
        },
        completeSetup: async ({ userName, companionName, personalContext }) => {
          const cleanContext = String(personalContext || "").trim();
          set({ userName: String(userName || "").trim(), companionName: String(companionName || "Flow").trim() || "Flow", personalContext: cleanContext, hasCompletedSetup: true });
          if (cleanContext) await get().savePersonalContext(cleanContext);
        },
      };
    },
    {
      name: "flowos-session-storage",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({
        userName: s.userName,
        companionName: s.companionName,
        personalContext: s.personalContext,
        hasCompletedSetup: s.hasCompletedSetup,
        sessionDuration: s.sessionDuration,
        mediaDucking: s.mediaDucking,
        selectedCharacterId: s.selectedCharacterId,
        leanCoreMode: s.leanCoreMode,
        avatarEnabled: s.avatarEnabled,
        focusMateEnabled: s.focusMateEnabled,
        palmShareEnabled: s.palmShareEnabled,
        autoSendExplicitMessage: s.autoSendExplicitMessage,
        voiceOutputMode: s.voiceOutputMode,
        callingPrefs: s.callingPrefs,
        avatarPrefs: s.avatarPrefs,
      }),
    }
  )
);
