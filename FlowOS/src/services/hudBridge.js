/**
 * Zero-dependency HUD event bus decoupling action recipes from useSessionStore.js
 * (eliminates Metro Require cycles: useSessionStore → actionExecutor → recipe → useSessionStore).
 */
const listeners = new Set();
let autoClearTimer = null;
let lastLabel = null;
let lastOrbState = undefined;

export const emitHudUpdate = ({ ephemeralAction, orbState } = {}) => {
  const payload = {};
  if (ephemeralAction !== undefined && ephemeralAction !== lastLabel) {
    lastLabel = ephemeralAction;
    payload.ephemeralAction = ephemeralAction;
  }
  if (orbState !== undefined && orbState !== lastOrbState) {
    lastOrbState = orbState;
    payload.orbState = orbState;
  }
  if (!Object.keys(payload).length) return;
  listeners.forEach((cb) => {
    try { cb(payload); } catch { /* safe ignore */ }
  });
};

export const setHudStatus = (label, orbState = "thinking", autoClearMs = 0) => {
  if (autoClearTimer) {
    clearTimeout(autoClearTimer);
    autoClearTimer = null;
  }
  emitHudUpdate({ ephemeralAction: label, orbState });
  if (autoClearMs > 0) {
    autoClearTimer = setTimeout(() => {
      autoClearTimer = null;
      if (lastLabel === label) {
        emitHudUpdate({ ephemeralAction: null });
      }
    }, autoClearMs);
  }
};

export const subscribeHudUpdates = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};
