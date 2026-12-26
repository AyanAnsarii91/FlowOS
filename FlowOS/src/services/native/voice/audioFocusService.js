import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const AudioFocusNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowAudioFocus") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[AudioFocus] error:", err?.message || String(err));
    return fallback;
  }
};

/** Requests transient ducking focus so background music lowers while FlowOS speaks/listens. */
export const requestDuckFocus = () =>
  AudioFocusNative?.requestDuckFocus
    ? safeCall(() => AudioFocusNative.requestDuckFocus(), { ok: false, granted: false })
    : Promise.resolve({ ok: false, granted: false, reason: "native_unavailable" });

/** Releases ducking focus so background media returns to normal volume. */
export const abandonDuckFocus = () =>
  AudioFocusNative?.abandonDuckFocus
    ? safeCall(() => AudioFocusNative.abandonDuckFocus(), { ok: true })
    : Promise.resolve({ ok: true });

/** Checks hardware Acoustic Echo Cancellation (AEC) and Noise Suppressor support. */
export const getAudioCapabilities = () =>
  AudioFocusNative?.getAudioCapabilities
    ? safeCall(
        () => AudioFocusNative.getAudioCapabilities(),
        { ok: false, aecAvailable: false, noiseSuppressorAvailable: false }
      )
    : Promise.resolve({ ok: false, aecAvailable: false, noiseSuppressorAvailable: false, reason: "native_unavailable" });
