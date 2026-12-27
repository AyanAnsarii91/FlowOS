import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const CalendarNative =
  Platform.OS === "android" ? requireOptionalNativeModule("FlowCalendar") : null;

const safeCall = async (fn, fallback) => {
  try { return await fn(); } catch (err) {
    console.warn("[Calendar] error:", err?.message || String(err));
    return fallback;
  }
};

/** Returns upcoming calendar events within the next hoursAhead hours (default 24). */
export const getUpcomingEvents = (hoursAhead = 24) =>
  CalendarNative?.getUpcomingEvents
    ? safeCall(
        () => CalendarNative.getUpcomingEvents(hoursAhead),
        { ok: false, events: [], reason: "error" }
      )
    : Promise.resolve({ ok: false, events: [], reason: "native_unavailable" });
