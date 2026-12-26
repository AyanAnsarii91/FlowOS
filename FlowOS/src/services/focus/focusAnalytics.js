import { formatMinOfDay, getPackageLabel } from "./focusStore";

/**
 * Pure deterministic analytics (zero LLM) for FocusMate AI.
 */
export const computeTodayFocusMinutes = (store) => {
  const todayStr = new Date().toISOString().slice(0, 10);
  const completedToday = (store.blocks || [])
    .filter((b) => b.completedAt && new Date(b.completedAt).toISOString().slice(0, 10) === todayStr)
    .reduce((sum, b) => sum + (Number(b.focusMinutes) || 0), 0);
  const activeBonus = store.activeBlock
    ? Math.floor(Math.max(0, Date.now() - store.activeBlock.startedAt - (store.activeBlock.pausedMs || 0)) / 60000)
    : 0;
  return Math.max(0, completedToday + activeBonus);
};

export const computeTodayDistractions = (store) => {
  const todayStr = new Date().toISOString().slice(0, 10);
  return (store.distractionEvents || []).filter(
    (e) => e.ts && new Date(e.ts).toISOString().slice(0, 10) === todayStr
  );
};

export const computeTopDistractor = (store) => {
  const map = store.habitProfile?.topDistractors || {};
  const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
  if (!sorted.length) return { label: "None yet", packageName: "", count: 0 };
  const [pkg, count] = sorted[0];
  return { label: getPackageLabel(pkg), packageName: pkg, count };
};

export const computeBestHourWindow = (store) => {
  const arr = store.habitProfile?.hourlySuccess || [];
  let bestIdx = 9;
  let bestSum = -1;
  for (let h = 0; h < 24; h++) {
    const sum = (arr[h] || 0) + (arr[(h + 1) % 24] || 0);
    if (sum > bestSum) {
      bestSum = sum;
      bestIdx = h;
    }
  }
  if (bestSum <= 0) return "09:00–11:00";
  return `${formatMinOfDay(bestIdx * 60)}–${formatMinOfDay((bestIdx + 2) * 60)}`;
};

export const computeFocusScore = (store) => {
  const todayMin = computeTodayFocusMinutes(store);
  const target = (store.goals || []).reduce((s, g) => s + (Number(g.targetDailyMin) || 0), 0) || 60;
  const completionRatio = Math.min(1, todayMin / Math.max(30, target));
  const streakBonus = Math.min(15, (store.habitProfile?.currentStreak || 0) * 3);
  const todayDistractions = computeTodayDistractions(store).length;
  const penalty = Math.min(30, todayDistractions * 5);
  return Math.max(0, Math.min(100, Math.round(completionRatio * 85 + streakBonus - penalty)));
};

export const getAdaptiveSuggestion = (store) => {
  const top = computeTopDistractor(store);
  const windowStr = computeBestHourWindow(store);
  const distractions = computeTodayDistractions(store);
  if (top.count >= 3) {
    return `You opened ${top.label} ${top.count}× during focus blocks. Move your hardest task into ${windowStr} and try Pill + Voice nudges.`;
  }
  if (distractions.length === 0 && (store.habitProfile?.currentStreak || 0) >= 2) {
    return `Strong ${store.habitProfile.currentStreak}-day streak! Your peak window is ${windowStr} — add a 25m sprint there to lock momentum.`;
  }
  return `Peak window estimated at ${windowStr}. Complete 2 focused blocks to personalize adaptive schedule recommendations.`;
};
