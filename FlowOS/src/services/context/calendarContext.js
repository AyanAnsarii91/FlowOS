import { getUpcomingEvents } from "../native/system/personal/calendarService";
import { hasRuntimePermission } from "../permissions/jitPermissions";

const MAX_EVENTS = 8;

const formatTime = (ms, allDay) => {
  if (allDay) return "All day";
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
};

/**
 * Fetches upcoming calendar events safely (next 12-24h) and returns a compact array
 * capped at 8 items. Never throws or nags when permission is missing.
 */
export const getCompactCalendarEvents = async (hoursAhead = 18) => {
  try {
    if (!(await hasRuntimePermission("READ_CALENDAR"))) {
      return [];
    }
    const res = await getUpcomingEvents(hoursAhead);
    if (!res?.ok || !Array.isArray(res.events) || res.events.length === 0) {
      return [];
    }
    return res.events.slice(0, MAX_EVENTS).map((e) => ({
      title: String(e?.title || "Untitled").trim().slice(0, 80),
      startTime: formatTime(e?.startMs, Boolean(e?.allDay)),
      endTime: formatTime(e?.endMs, Boolean(e?.allDay)),
      allDay: Boolean(e?.allDay),
    }));
  } catch {
    return [];
  }
};

/**
 * Formats compact calendar events into a minimal prompt string (empty string if none).
 */
export const formatCalendarContext = (events = []) => {
  if (!Array.isArray(events) || events.length === 0) return "";
  return events
    .slice(0, MAX_EVENTS)
    .map((e) => {
      const when = e.allDay ? "All day" : `${e.startTime}${e.endTime ? `–${e.endTime}` : ""}`;
      return `- ${when}: ${e.title}`;
    })
    .join("\n");
};

/** Convenience helper returning the ready-to-send compact calendar context string. */
export const loadCalendarContext = async (hoursAhead = 18) => {
  const events = await getCompactCalendarEvents(hoursAhead);
  return formatCalendarContext(events);
};
