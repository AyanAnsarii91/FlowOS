/**
 * Inline WebView JS module: Rig-Probing Lip-Sync & True PCM Energy Engine.
 * - Probes actual megumi.vrm expression/bone names once on load (logs to Metro).
 * - Decodes real PCM energy (~35 Hz) via Web Audio AudioContext.decodeAudioData()
 *   (ZERO fake RMS on compressed MP3 bytes!).
 * - Anchors playback strictly to a single audio clock (smooth slew, hard-snap if drift > 100ms).
 * - Instant zero-lag mouth close on stop/barge-in. Zero per-frame React bridge spam.
 */
/**
 * Pure asymmetric attack/release mouth damper (unit-testable):
 * - Attack (~55ms, lambda=18) opens crisply on syllable onset
 * - Release (~115ms, lambda=8.7) closes softly (kills spiky 0->1->0 flapping!)
 */
export const smoothMouthEnvelope = (cur, target, dt = 0.016) => {
  const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0.016));
  const safeCur = Math.max(0, Math.min(0.7, Number.isFinite(cur) ? cur : 0));
  const safeTgt = Math.max(0, Math.min(0.7, Number.isFinite(target) ? target : 0));
  const lambda = safeTgt > safeCur ? 18.0 : 8.7;
  const alpha = 1 - Math.exp(-lambda * safeDt);
  return Math.max(0, Math.min(0.7, safeCur + (safeTgt - safeCur) * alpha));
};

export const LIP_SYNC_ENGINE_JS = `
const createLipSyncEngine = ({ cfg, post } = {}) => {
  const mouthKeys = ["aa", "ih", "ou", "ee", "oh"];
  const emotionKeys = ["happy", "joy", "fun", "relaxed", "angry", "sad", "sorrow", "surprised", "Surprised", "neutral"];
  const MOUTH_CAPS = (cfg && cfg.mouthCaps) || { aa: 0.64, oh: 0.62, ou: 0.54, ih: 0.54, ee: 0.58 };
  const DRIFT_SNAP_MS = (cfg && cfg.driftSnapMs) || 100;
  const DRIFT_SLEW = (cfg && cfg.driftSlewRate) || 10.0;
  const ENV_HZ = (cfg && cfg.envelopeHz) || 35;
  const SHORT_TO_CANON = { a: "aa", i: "ih", u: "ou", e: "ee", o: "oh", aa: "aa", ih: "ih", ou: "ou", ee: "ee", oh: "oh" };

  const exprCurrent = {};
  const exprTarget = {};
  [...mouthKeys, ...emotionKeys, "blink", "blinkLeft", "blinkRight"].forEach((k) => {
    exprCurrent[k] = 0;
    exprTarget[k] = 0;
  });

  const EXPR_ALIASES = {
    aa: ["aa", "a"], ih: ["ih", "i"], ou: ["ou", "u"], ee: ["ee", "e"], oh: ["oh", "o"],
    happy: ["happy", "joy"], joy: ["joy", "happy"], fun: ["fun", "happy", "joy"], relaxed: ["relaxed", "fun"],
    sad: ["sad", "sorrow"], sorrow: ["sorrow", "sad"],
    angry: ["angry"], surprised: ["surprised", "Surprised"], Surprised: ["Surprised", "surprised"], neutral: ["neutral"],
    blink: ["blink", "Blink"], blinkLeft: ["blinkLeft"], blinkRight: ["blinkRight"],
  };

  const EMOTION_MAP = {
    happy: { key: "happy", cap: 0.14 }, joy: { key: "joy", cap: 0.14 },
    fun: { key: "fun", cap: 0.12 }, playful: { key: "fun", cap: 0.14 },
    curious: { key: "surprised", cap: 0.24 }, warm: { key: "happy", cap: 0.14 },
    relaxed: { key: "relaxed", cap: 0.35 },
    celebratory: { key: "joy", cap: 0.14 }, confident: { key: "neutral", cap: 0 },
    helpful: { key: "fun", cap: 0.10 }, calm: { key: "neutral", cap: 0 },
    empathetic: { key: "sorrow", cap: 0.22 }, alert: { key: "surprised", cap: 0.20 },
    focused: { key: "neutral", cap: 0 }, sad: { key: "sad", cap: 0.32 },
    sorrow: { key: "sorrow", cap: 0.32 }, angry: { key: "angry", cap: 0.32 },
    surprised: { key: "surprised", cap: 0.26 }, neutral: { key: "neutral", cap: 0 },
  };

  let rig = { expressions: new Set(), hasBlinkLR: false, hasEyes: false };
  let isSpeaking = false;
  let timeline = null;
  let energyEnv = null; // Float32Array 0..1 at ENV_HZ from real decoded PCM
  let metaDurationMs = 0;
  let metaSource = "fallback";
  let metaMood = "calm";
  let playbackMs = 0;
  let anchorMs = null;
  let timelineIdx = 0;
  let lastCueIdx = -1;
  let startDriftMs = 0;
  let onCueCallback = null;
  let onPeakCallback = null;
  let audioCtx = null;
  let decodeToken = 0;
  let lastPeakVal = 0;

  const probeRig = (vrm) => {
    const names = [];
    const em = vrm && vrm.expressionManager;
    if (em) {
      try {
        if (em.expressionMap) names.push(...Object.keys(em.expressionMap));
        else if (Array.isArray(em.expressions)) {
          em.expressions.forEach((e) => { if (e && e.expressionName) names.push(e.expressionName); });
        }
      } catch (_e) {}
    }
    const set = new Set(names);
    const hasBlinkLR = set.has("blinkLeft") && set.has("blinkRight");
    const hasEyes = Boolean(vrm && vrm.humanoid && vrm.humanoid.getNormalizedBoneNode("leftEye"));
    rig = { expressions: set, hasBlinkLR, hasEyes };
    if (typeof post === "function") {
      post("log", {
        level: "warn",
        message: "[AvatarRig] expressions=[" + names.slice(0, 24).join(",") + "] blinkLR=" + hasBlinkLR + " eyes=" + hasEyes,
      });
    }
    return rig;
  };

  const decodeAudioEnvelope = async (audioBase64, token) => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC || !audioBase64) return;
      if (!audioCtx) audioCtx = new AC();
      const bin = atob(audioBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const decoded = await audioCtx.decodeAudioData(bytes.buffer.slice(0));
      if (token !== decodeToken) return;
      const ch = decoded.getChannelData(0);
      const sr = decoded.sampleRate || 24000;
      const hop = Math.max(1, Math.round(sr / ENV_HZ));
      const frames = Math.max(1, Math.floor(ch.length / hop));
      const env = new Float32Array(frames);
      let peak = 0.001;
      for (let f = 0; f < frames; f += 1) {
        const start = f * hop;
        const end = Math.min(ch.length, start + hop);
        let sum = 0;
        for (let s = start; s < end; s += 1) sum += ch[s] * ch[s];
        const rms = Math.sqrt(sum / Math.max(1, end - start));
        env[f] = rms;
        if (rms > peak) peak = rms;
      }
      // Normalize softly with slight floor suppression so silence stays closed
      for (let f = 0; f < frames; f += 1) {
        const norm = env[f] / peak;
        env[f] = norm < 0.08 ? 0 : Math.min(1, Math.pow(norm, 0.72));
      }
      energyEnv = env;
    } catch (_e) {
      // Never block playback; falls back cleanly to viseme word stress weights
    }
  };

  const prepare = (payload = {}) => {
    decodeToken += 1;
    const token = decodeToken;
    timeline = Array.isArray(payload.timeline) && payload.timeline.length > 0 ? payload.timeline : null;
    metaDurationMs = Number(payload.durationMs) || 0;
    metaSource = String(payload.source || (timeline ? "tts_meta" : "fallback"));
    metaMood = String(payload.mood || "calm");
    energyEnv = Array.isArray(payload.energyEnv) && payload.energyEnv.length > 0
      ? new Float32Array(payload.energyEnv)
      : null;
    playbackMs = 0;
    anchorMs = null;
    timelineIdx = 0;
    lastCueIdx = -1;
    if (!energyEnv && payload.audioBase64) decodeAudioEnvelope(payload.audioBase64, token);
  };

  const start = (payload = {}) => {
    if (Array.isArray(payload.timeline) && payload.timeline.length > 0 && !timeline) {
      timeline = payload.timeline;
    }
    playbackMs = Math.max(0, Number(payload.positionMs) || 0);
    anchorMs = playbackMs;
    startDriftMs = Math.round(playbackMs);
    timelineIdx = 0;
    lastCueIdx = -1;
    isSpeaking = true;
  };

  const anchor = (positionMs) => {
    const pos = Number(positionMs);
    if (!Number.isFinite(pos) || pos < 0 || !isSpeaking) return;
    anchorMs = pos;
    const drift = pos - playbackMs;
    if (Math.abs(drift) > DRIFT_SNAP_MS) {
      playbackMs = pos;
      timelineIdx = 0;
    }
  };

  const extend = (payload = {}) => {
    if (!isSpeaking) return;
    const nextDur = Number(payload.durationMs) || 0;
    if (nextDur > metaDurationMs) metaDurationMs = nextDur;
    if (Array.isArray(payload.appendEnv) && payload.appendEnv.length > 0) {
      const prevLen = energyEnv ? energyEnv.length : 0;
      const merged = new Float32Array(prevLen + payload.appendEnv.length);
      if (energyEnv) merged.set(energyEnv, 0);
      merged.set(payload.appendEnv, prevLen);
      energyEnv = merged;
    }
    if (Array.isArray(payload.appendTimeline) && payload.appendTimeline.length > 0) {
      timeline = (timeline || []).concat(payload.appendTimeline);
    }
  };

  const stop = (isBargeIn = false) => {
    const endDrift = metaDurationMs > 0 ? Math.round(playbackMs - metaDurationMs) : 0;
    if (isSpeaking && typeof post === "function") {
      post("log", {
        level: "warn",
        message: "[lipSync] duration_ms=" + metaDurationMs + " visemes=" + (timeline ? timeline.length : 0) +
          " env_pts=" + (energyEnv ? energyEnv.length : 0) + " source=" + metaSource +
          " start_drift_ms=" + startDriftMs + " end_drift_ms=" + endDrift +
          " mood=" + metaMood + (isBargeIn ? " barge_in=true" : ""),
      });
    }
    isSpeaking = false;
    playbackMs = 0;
    anchorMs = null;
    mouthKeys.forEach((k) => {
      exprTarget[k] = 0;
      if (isBargeIn) exprCurrent[k] *= 0.2;
    });
  };

  const setEmotion = (name, weight = 0.45) => {
    const entry = EMOTION_MAP[String(name || "neutral").toLowerCase()] || EMOTION_MAP.neutral;
    const rawW = Math.max(0, Math.min(1, Number(weight) || 0));
    const cap = isSpeaking && (entry.key === "happy" || entry.key === "joy" || entry.key === "fun") ? 0.14 : entry.cap;
    const safeW = cap > 0 ? Math.min(rawW, cap) : 0;
    emotionKeys.forEach((k) => {
      exprTarget[k] = k === entry.key && entry.key !== "neutral" ? safeW : 0;
    });
  };

  const setExpression = (name, value) => {
    const mapped = SHORT_TO_CANON[String(name || "").toLowerCase()] || String(name || "").toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(exprTarget, mapped)) return;
    let clamped = Math.max(0, Math.min(1, Number(value) || 0));
    if (MOUTH_CAPS[mapped]) clamped = Math.min(clamped, MOUTH_CAPS[mapped]);
    exprTarget[mapped] = clamped;
  };

  let nanWarned = false;
  const applySafe = (em, name, value) => {
    const safeVal = Number.isFinite(value) ? value : 0;
    if (!Number.isFinite(value) && !nanWarned && typeof post === "function") {
      nanWarned = true;
      post("log", { level: "warn", message: "[AvatarDiag] sanitized_nan=expr:" + name });
    }
    const clamped = Math.max(0, Math.min(1, safeVal));
    const candidates = EXPR_ALIASES[name] || [name];
    for (let i = 0; i < candidates.length; i += 1) {
      const key = candidates[i];
      try {
        if (rig.expressions.size > 0 && !rig.expressions.has(key)) continue;
        em.setValue(key, clamped);
        return;
      } catch (_e) {}
    }
  };

  const update = ({ vrm, dt }) => {
    if (isSpeaking) {
      exprTarget.happy = Math.min(exprTarget.happy || 0, 0.14);
      exprTarget.joy = Math.min(exprTarget.joy || 0, 0.14);
      exprTarget.fun = Math.min(exprTarget.fun || 0, 0.12);

      playbackMs += dt * 1000;
      if (anchorMs !== null) {
        const drift = anchorMs - playbackMs;
        if (Math.abs(drift) > DRIFT_SNAP_MS) playbackMs = anchorMs;
        else playbackMs += drift * Math.min(1, dt * DRIFT_SLEW);
        anchorMs += dt * 1000;
      }

      let envGain = 1.0;
      if (energyEnv && energyEnv.length > 0) {
        const idx = Math.min(energyEnv.length - 1, Math.max(0, Math.floor((playbackMs / 1000) * ENV_HZ)));
        const e = energyEnv[idx];
        envGain = e < 0.04 ? 0.12 : 0.48 + e * 0.72;
        if (e - lastPeakVal > 0.22 && typeof onPeakCallback === "function") onPeakCallback(e);
        lastPeakVal = e * 0.65 + lastPeakVal * 0.35;
      }

      if (timeline && timeline.length > 0) {
        while (timelineIdx + 1 < timeline.length && timeline[timelineIdx + 1].t <= playbackMs) {
          timelineIdx += 1;
        }
        const frame = timeline[timelineIdx];
        if (frame && frame.cue && lastCueIdx !== timelineIdx) {
          lastCueIdx = timelineIdx;
          if (typeof onCueCallback === "function") onCueCallback(frame.cue);
        }
        const canon = SHORT_TO_CANON[frame && frame.v] || "aa";
        const cap = MOUTH_CAPS[canon] || 0.7;
        const rawW = Number(frame && frame.w) || 0;
        const w = rawW === 0 ? 0 : Math.min(cap, rawW * envGain);
        mouthKeys.forEach((k) => { exprTarget[k] = k === canon ? w : 0; });
      } else if (energyEnv && energyEnv.length > 0) {
        const open = Math.min(MOUTH_CAPS.aa * 0.8, envGain * 0.52);
        mouthKeys.forEach((k) => { exprTarget[k] = k === "aa" ? open : 0; });
      } else {
        mouthKeys.forEach((k) => { exprTarget[k] = 0; });
      }
    } else {
      mouthKeys.forEach((k) => { exprTarget[k] = 0; });
    }

    const em = vrm && vrm.expressionManager;
    if (em) {
      Object.keys(exprTarget).forEach((k) => {
        if ((k === "blinkLeft" || k === "blinkRight") && !rig.hasBlinkLR) return;
        const isMouth = Boolean(MOUTH_CAPS[k]);
        const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0.016));
        const curPrev = Number.isFinite(exprCurrent[k]) ? exprCurrent[k] : 0;
        const tgtVal = Number.isFinite(exprTarget[k]) ? Math.max(0, Math.min(1, exprTarget[k])) : 0;
        if ((!Number.isFinite(exprCurrent[k]) || !Number.isFinite(exprTarget[k])) && !nanWarned && typeof post === "function") {
          nanWarned = true;
          post("log", { level: "warn", message: "[AvatarDiag] sanitized_nan=state:" + k });
        }
        exprCurrent[k] = curPrev;
        exprTarget[k] = tgtVal;
        // Asymmetric attack (~55ms) / release (~115ms) kills spiky open-close flapping!
        const lambda = isMouth ? (tgtVal > curPrev ? 18.0 : 8.7) : 10.0;
        const alpha = 1 - Math.exp(-lambda * safeDt);
        exprCurrent[k] = Math.max(0, Math.min(1, curPrev + (tgtVal - curPrev) * alpha));
        applySafe(em, k, exprCurrent[k]);
      });
    }
  };

  return {
    exprTarget,
    probeRig,
    prepare,
    extend,
    start,
    anchor,
    stop,
    setEmotion,
    setExpression,
    setCueListener: (cb) => { onCueCallback = cb; },
    setPeakListener: (cb) => { onPeakCallback = cb; },
    getIsSpeaking: () => isSpeaking,
    getHasBlinkLR: () => rig.hasBlinkLR,
    getHasEyes: () => rig.hasEyes,
    update,
  };
};
`;
