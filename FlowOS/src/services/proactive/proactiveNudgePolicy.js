/**
 * Pure proactive nudge delivery policy & deferred queue manager (zero side effects).
 * Guarantees FlowOS NEVER interrupts active speech/thinking/listening and respects
 * per-category cooldowns, user toggles, and low/critical battery thresholds.
 */

export const DEFAULT_POLICY = {
  enabled: true,
  batteryAlertsEnabled: true,
  lowBatteryPct: 20,
  criticalBatteryPct: 15,
  globalCooldownMs: 3 * 60 * 1000,
  batteryCooldownMs: 30 * 60 * 1000,
  maxPending: 5,
};

const SAFE_SPEAK_STATES = new Set(["AMBIENT_STANDBY", "IDLE_STANDBY"]);

/**
 * Decides whether a proactive nudge may be spoken right now or should be queued/dropped.
 * Returns { speak: boolean, reason: string, queue: boolean }.
 */
export const shouldSpeakProactiveNudge = ({
  nudge,
  voiceState = "AMBIENT_STANDBY",
  policy = DEFAULT_POLICY,
  lastSpokenAt = 0,
  batteryLastAlertAt = 0,
  nowMs = Date.now(),
} = {}) => {
  const cfg = { ...DEFAULT_POLICY, ...(policy || {}) };
  if (!nudge || typeof nudge !== "object") {
    return { speak: false, reason: "no_nudge", queue: false };
  }
  if (!cfg.enabled) {
    return { speak: false, reason: "policy_disabled", queue: false };
  }
  const isBattery = nudge.type === "battery";
  if (isBattery && !cfg.batteryAlertsEnabled) {
    return { speak: false, reason: "battery_alerts_disabled", queue: false };
  }

  // Strictly block proactive speech during any active voice phase
  if (!SAFE_SPEAK_STATES.has(String(voiceState || ""))) {
    return { speak: false, reason: "voice_busy", queue: true };
  }

  // Battery alerts always respect batteryCooldownMs (prevents nagging every minute)
  if (isBattery) {
    if (batteryLastAlertAt > 0 && nowMs - batteryLastAlertAt < cfg.batteryCooldownMs) {
      return { speak: false, reason: "battery_cooldown", queue: false };
    }
    return { speak: true, reason: "battery_allowed", queue: false };
  }

  // Non-critical nudges obey globalCooldownMs
  const isCritical = nudge.severity === "critical";
  if (!isCritical && lastSpokenAt > 0 && nowMs - lastSpokenAt < cfg.globalCooldownMs) {
    return { speak: false, reason: "global_cooldown", queue: true };
  }

  return { speak: true, reason: "allowed", queue: false };
};

/**
 * Builds a concise low/critical battery nudge if discharging and <= lowBatteryPct.
 */
export const createBatteryNudge = ({
  batteryPct,
  isCharging = false,
  nowMs = Date.now(),
  policy = DEFAULT_POLICY,
} = {}) => {
  const cfg = { ...DEFAULT_POLICY, ...(policy || {}) };
  if (isCharging) return null;
  const pct = Number(batteryPct);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100 || pct > cfg.lowBatteryPct) {
    return null;
  }
  const severity = pct <= cfg.criticalBatteryPct ? "critical" : "low";
  const rounded = Math.round(pct);
  return {
    id: `bat_${rounded}_${nowMs}`,
    pairKey: `battery:${severity}`,
    type: "battery",
    severity,
    batteryPct: rounded,
    textEn: severity === "critical"
      ? `Battery is critical at ${rounded}%. Please plug in your charger.`
      : `Battery is down to ${rounded}%. You may want to charge soon.`,
    textHinglish: severity === "critical"
      ? `Battery sirf ${rounded}% bachi hai. Charger laga lo.`
      : `Battery ${rounded}% ho gayi hai. Charger laga dena.`,
    ts: nowMs,
  };
};

const nudgeKey = (nudge) => String(nudge?.pairKey || `${nudge?.type || "nudge"}:${nudge?.id || ""}`);

/**
 * Adds a deferred nudge to the pending queue (deduped by pairKey, capped at maxPending).
 */
export const enqueuePendingNudge = (queue = [], nudge, maxPending = DEFAULT_POLICY.maxPending) => {
  if (!nudge || typeof nudge !== "object") return Array.isArray(queue) ? [...queue] : [];
  const cap = Math.max(1, Number(maxPending) || DEFAULT_POLICY.maxPending);
  const key = nudgeKey(nudge);
  const filtered = (Array.isArray(queue) ? queue : []).filter((item) => nudgeKey(item) !== key);
  const next = [...filtered, nudge];
  // Prefer keeping critical nudges if trimming past cap
  if (next.length > cap) {
    next.sort((a, b) => {
      const sa = a?.severity === "critical" ? 1 : 0;
      const sb = b?.severity === "critical" ? 1 : 0;
      if (sa !== sb) return sb - sa;
      return (Number(b?.ts) || 0) - (Number(a?.ts) || 0);
    });
    return next.slice(0, cap);
  }
  return next;
};

/**
 * Pops the first eligible pending nudge given current voiceState and cooldown timestamps.
 * Returns { nudge, remaining }.
 */
export const popNextEligibleNudge = (queue = [], ctx = {}) => {
  const list = Array.isArray(queue) ? queue : [];
  for (let i = 0; i < list.length; i += 1) {
    const candidate = list[i];
    const decision = shouldSpeakProactiveNudge({ ...ctx, nudge: candidate });
    if (decision.speak) {
      return {
        nudge: candidate,
        remaining: [...list.slice(0, i), ...list.slice(i + 1)],
      };
    }
  }
  return { nudge: null, remaining: [...list] };
};
