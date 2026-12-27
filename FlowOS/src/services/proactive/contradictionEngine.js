/**
 * Pure rule-first contradiction & promise-conflict matcher (zero LLM/RN deps).
 * Detects:
 *   1. polarity_conflict — same subject/date, opposite affirm/negate polarity
 *   2. slot_conflict     — same date + overlapping time slot, competing subjects
 */
import { pruneExpiredClaims } from "./claimExtractor";

const HIGH_PRIORITY_SUBJECTS = new Set(["exam", "interview", "meeting", "class", "assignment"]);
const LEISURE_SUBJECTS = new Set(["movie", "hangout", "trip", "game", "party"]);
const DEFAULT_COOLDOWN_MS = 20 * 60 * 1000;
const MIN_CONFIDENCE = 0.65;
const UNDATED_WINDOW_MS = 18 * 60 * 60 * 1000;

const countSharedKeywords = (a, b) => {
  const setA = new Set(Array.isArray(a?.rawKeywords) ? a.rawKeywords : []);
  let shared = 0;
  for (const kw of Array.isArray(b?.rawKeywords) ? b.rawKeywords : []) {
    if (setA.has(kw)) shared += 1;
  }
  return shared;
};

const areDatesCompatible = (a, b) => {
  if (a.targetDate && b.targetDate) return a.targetDate === b.targetDate;
  // Allow one undated claim only when both statements are close in time (<= 18h)
  return Math.abs((Number(a.ts) || 0) - (Number(b.ts) || 0)) <= UNDATED_WINDOW_MS;
};

const doTimeSlotsOverlap = (a, b) => {
  if (a.hour24 !== null && a.hour24 !== undefined && b.hour24 !== null && b.hour24 !== undefined) {
    return Math.abs(Number(a.hour24) - Number(b.hour24)) <= 1.5; // within +-90 min
  }
  if (a.dayPart && b.dayPart) return a.dayPart === b.dayPart;
  return false;
};

const isSlotConflictPair = (a, b) => {
  if (!a.subject || !b.subject || a.subject === b.subject) return false;
  const aHigh = HIGH_PRIORITY_SUBJECTS.has(a.subject);
  const bHigh = HIGH_PRIORITY_SUBJECTS.has(b.subject);
  const aLeisure = LEISURE_SUBJECTS.has(a.subject);
  const bLeisure = LEISURE_SUBJECTS.has(b.subject);
  if ((aHigh && bLeisure) || (bHigh && aLeisure)) return true;
  if (aHigh && bHigh && a.hour24 !== null && b.hour24 !== null) {
    return Math.abs(Number(a.hour24) - Number(b.hour24)) <= 1.5;
  }
  return false;
};

const buildPairKey = (type, a, b) => {
  const subs = [String(a.subject || ""), String(b.subject || "")].sort().join("|");
  const datePart = a.targetDate || b.targetDate || "undated";
  const slotPart = a.dayPart && b.dayPart && a.dayPart === b.dayPart ? a.dayPart : "any";
  return `${type}:${subs}:${datePart}:${slotPart}`;
};

const formatDateHint = (claim) => {
  if (claim?.dayPart) return claim.dayPart;
  return "then";
};

const buildNudgeTexts = (type, prior, next) => {
  if (type === "polarity_conflict") {
    const subj = prior.subject || next.subject || "plan";
    const en = `Heads up: earlier you planned ${subj}, now it sounds cancelled. Want to update it?`;
    const hi = `Dhyan dena: pehle ${subj} ka plan tha, ab nahi lag raha. Update kar doon?`;
    return { nudgeTextEn: en, nudgeTextHinglish: hi };
  }
  const highFirst = HIGH_PRIORITY_SUBJECTS.has(prior.subject);
  const important = highFirst ? prior : next;
  const other = highFirst ? next : prior;
  const slot = formatDateHint(important);
  const en = `Heads up: your ${important.subject} (${slot}) overlaps with your ${other.subject} plan.`;
  const hi = `Heads up: ${slot} tumhara ${important.subject} hai, jo ${other.subject} plan se clash kar raha hai.`;
  return { nudgeTextEn: en, nudgeTextHinglish: hi };
};

const scorePair = (prior, next) => {
  const normPrior = String(prior.rawText || "").toLowerCase().trim();
  const normNext = String(next.rawText || "").toLowerCase().trim();
  if (!normPrior || !normNext || prior.id === next.id || normPrior === normNext) return null;
  if (!areDatesCompatible(prior, next)) return null;

  // 1. Polarity conflict (same subject/keywords, opposite affirm vs negate)
  const sameSubject = prior.subject && next.subject && prior.subject === next.subject;
  const sharedKw = countSharedKeywords(prior, next);
  if ((sameSubject || sharedKw >= 2) && prior.polarity !== next.polarity) {
    // Reject if both specify DIFFERENT dayParts (e.g. morning gym skipped vs evening gym ok)
    if (prior.dayPart && next.dayPart && prior.dayPart !== next.dayPart) return null;
    let conf = sameSubject ? 0.78 : 0.70;
    if (prior.targetDate && next.targetDate && prior.targetDate === next.targetDate) conf += 0.1;
    if (!prior.dayPart || !next.dayPart || prior.dayPart === next.dayPart) conf += 0.05;
    if (prior.kind === "promise" || next.kind === "promise") conf += 0.05;
    return { type: "polarity_conflict", confidence: Number(Math.min(0.98, conf).toFixed(2)) };
  }

  // 2. Slot conflict (same targetDate, overlapping dayPart/hour, competing subjects)
  if (
    prior.polarity === "affirm" &&
    next.polarity === "affirm" &&
    prior.targetDate &&
    next.targetDate &&
    prior.targetDate === next.targetDate &&
    doTimeSlotsOverlap(prior, next) &&
    isSlotConflictPair(prior, next)
  ) {
    let conf = 0.76;
    if (prior.hour24 !== null && next.hour24 !== null && Math.abs(prior.hour24 - next.hour24) <= 1.5) {
      conf += 0.1;
    }
    if (prior.dayPart && next.dayPart && prior.dayPart === next.dayPart) conf += 0.06;
    return { type: "slot_conflict", confidence: Number(Math.min(0.98, conf).toFixed(2)) };
  }

  return null;
};

/**
 * Checks a newly extracted claim against existing claims for contradictions or clashes.
 * Returns the highest-confidence non-suppressed conflict object, or null.
 */
export const detectContradiction = (
  newClaim,
  existingClaims = [],
  { nowMs = Date.now(), cooldownMap = {}, cooldownMs = DEFAULT_COOLDOWN_MS } = {}
) => {
  if (!newClaim || typeof newClaim !== "object") return null;
  const active = pruneExpiredClaims(existingClaims, nowMs);
  if (!active.length) return null;

  let best = null;
  for (const prior of active) {
    const scored = scorePair(prior, newClaim);
    if (!scored || scored.confidence < MIN_CONFIDENCE) continue;

    const pairKey = buildPairKey(scored.type, prior, newClaim);
    const lastAlertMs = Number(cooldownMap?.[pairKey]) || 0;
    if (lastAlertMs > 0 && nowMs - lastAlertMs < cooldownMs) continue;

    if (!best || scored.confidence > best.confidence) {
      const texts = buildNudgeTexts(scored.type, prior, newClaim);
      best = {
        conflict: true,
        type: scored.type,
        pairKey,
        confidence: scored.confidence,
        priorClaim: prior,
        newClaim,
        ...texts,
      };
    }
  }
  return best;
};
