/**
 * Inline WebView JS module: Lip-Sync & Expression Engine.
 * Supports VRM 0.x (a/i/u/e/o, joy, fun, sorrow, angry, blink) and VRM 1.0 aliases.
 * Plays exact timed viseme sequences ({ t, v, w, cue? }[]) with smooth lerping and
 * strict eye-safe emotion caps so Megumi's eyelids never squint shut during speech.
 */
export const LIP_SYNC_ENGINE_JS = `
const createLipSyncEngine = () => {
  const mouthKeys = ["aa", "ih", "ou", "ee", "oh"];
  const emotionKeys = ["happy", "joy", "fun", "angry", "sad", "sorrow", "surprised", "neutral"];

  const MOUTH_CAPS = { aa: 0.72, oh: 0.58, ou: 0.42, ih: 0.45, ee: 0.52 };
  const SHORT_TO_CANON = { a: "aa", i: "ih", u: "ou", e: "ee", o: "oh" };
  const VOWEL_SEQ = ["aa", "ih", "oh", "ee", "aa", "ou", "ih", "aa", "ee", "oh"];

  const exprCurrent = {};
  const exprTarget = {};
  [...mouthKeys, ...emotionKeys, "blink"].forEach((k) => {
    exprCurrent[k] = 0;
    exprTarget[k] = 0;
  });

  const EXPR_ALIASES = {
    aa: ["aa", "a"], ih: ["ih", "i"], ou: ["ou", "u"], ee: ["ee", "e"], oh: ["oh", "o"],
    happy: ["happy", "joy"], joy: ["joy", "happy"], fun: ["fun", "happy", "joy"],
    sad: ["sad", "sorrow"], sorrow: ["sorrow", "sad"],
    angry: ["angry"], surprised: ["surprised"], neutral: ["neutral"], blink: ["blink", "Blink"],
  };

  // Maps backend emotion tags to safe VRM expressions
  const EMOTION_MAP = {
    happy: { key: "happy", cap: 0.14 },
    joy: { key: "joy", cap: 0.14 },
    fun: { key: "fun", cap: 0.12 },
    playful: { key: "fun", cap: 0.14 },
    curious: { key: "surprised", cap: 0.24 },
    empathetic: { key: "sorrow", cap: 0.22 },
    focused: { key: "neutral", cap: 0 },
    sad: { key: "sad", cap: 0.35 },
    sorrow: { key: "sorrow", cap: 0.35 },
    angry: { key: "angry", cap: 0.35 },
    surprised: { key: "surprised", cap: 0.28 },
    neutral: { key: "neutral", cap: 0 },
  };

  let isSpeaking = false;
  let baseAmplitude = 0.55;
  let timeline = null; // [{ t, v, w, cue? }]
  let timelineElapsedMs = 0;
  let timelineIdx = 0;
  let lastCueTriggered = -1;
  let onCueCallback = null;

  // Fallback syllable state (used only when no viseme timeline is provided)
  let syllableTimer = 0;
  let syllableDuration = 0.17;
  let pauseTimer = 0;
  let syllablesInWord = 2;
  let vowelIdx = 0;
  let activeVowel = "aa";
  let syllablePeak = 0.85;

  const setCueListener = (cb) => { onCueCallback = cb; };

  const setTimeline = (frames) => {
    if (Array.isArray(frames) && frames.length > 0) {
      timeline = frames;
      timelineElapsedMs = 0;
      timelineIdx = 0;
      lastCueTriggered = -1;
    } else {
      timeline = null;
    }
  };

  const setSpeaking = (speaking, amplitude) => {
    const next = Boolean(speaking);
    if (next && !isSpeaking) {
      syllableTimer = 0;
      syllableDuration = 0.15 + Math.random() * 0.08;
      pauseTimer = 0;
      syllablesInWord = 2 + Math.floor(Math.random() * 3);
    }
    isSpeaking = next;
    if (typeof amplitude === "number" && Number.isFinite(amplitude) && amplitude > 0) {
      baseAmplitude = Math.max(0.35, Math.min(0.85, amplitude));
    } else if (isSpeaking) {
      baseAmplitude = 0.55;
    }
    if (!isSpeaking) {
      timeline = null;
      mouthKeys.forEach((k) => { exprTarget[k] = 0; });
    }
  };

  const setAmplitude = (amplitude) => {
    const val = Number(amplitude);
    if (Number.isFinite(val) && val > 0) baseAmplitude = Math.max(0.35, Math.min(0.85, val));
  };

  const setEmotion = (name, weight = 0.45) => {
    const entry = EMOTION_MAP[String(name || "neutral").toLowerCase()] || EMOTION_MAP.neutral;
    const rawW = Math.max(0, Math.min(1, Number(weight) || 0));
    const safeW = entry.cap > 0 ? Math.min(rawW, isSpeaking && (entry.key === "happy" || entry.key === "joy" || entry.key === "fun") ? 0.14 : entry.cap) : 0;
    emotionKeys.forEach((k) => {
      exprTarget[k] = k === entry.key && entry.key !== "neutral" ? safeW : 0;
    });
  };

  const setExpression = (name, value) => {
    const key = String(name || "").toLowerCase();
    const mapped = SHORT_TO_CANON[key] || key;
    if (Object.prototype.hasOwnProperty.call(exprTarget, mapped)) {
      let clamped = Math.max(0, Math.min(1, Number(value) || 0));
      if (MOUTH_CAPS[mapped]) clamped = Math.min(clamped, MOUTH_CAPS[mapped]);
      if (mapped === "joy" || mapped === "fun" || mapped === "happy") clamped = Math.min(clamped, isSpeaking ? 0.14 : 0.15);
      exprTarget[mapped] = clamped;
    }
  };

  const applySafe = (em, name, value) => {
    const clamped = Math.max(0, Math.min(1, value));
    const candidates = EXPR_ALIASES[name] || [name];
    for (let i = 0; i < candidates.length; i += 1) {
      const key = candidates[i];
      try {
        if (typeof em.getExpression === "function" && em.getExpression(key)) {
          em.setValue(key, clamped);
          return;
        }
        em.setValue(key, clamped);
        return;
      } catch (_e) {}
    }
  };

  const update = ({ vrm, dt }) => {
    // Hard guard against joy/fun overriding eyelids while talking
    if (isSpeaking) {
      exprTarget.happy = Math.min(exprTarget.happy || 0, 0.14);
      exprTarget.joy = Math.min(exprTarget.joy || 0, 0.14);
      exprTarget.fun = Math.min(exprTarget.fun || 0, 0.12);
    }

    if (isSpeaking && timeline && timeline.length > 0) {
      timelineElapsedMs += dt * 1000;
      while (timelineIdx + 1 < timeline.length && timeline[timelineIdx + 1].t <= timelineElapsedMs) {
        timelineIdx += 1;
      }
      const frame = timeline[timelineIdx];
      if (frame && frame.cue && lastCueTriggered !== timelineIdx) {
        lastCueTriggered = timelineIdx;
        if (typeof onCueCallback === "function") onCueCallback(frame.cue);
      }
      const canon = SHORT_TO_CANON[frame?.v] || "aa";
      const cap = MOUTH_CAPS[canon] || 0.38;
      const weight = Math.min(cap, Math.max(0, Number(frame?.w) || 0));
      mouthKeys.forEach((k) => { exprTarget[k] = k === canon ? weight : 0; });
    } else if (isSpeaking) {
      if (pauseTimer > 0) {
        pauseTimer -= dt;
        mouthKeys.forEach((k) => { exprTarget[k] = 0; });
      } else {
        syllableTimer += dt;
        if (syllableTimer >= syllableDuration) {
          syllableTimer = 0;
          syllableDuration = 0.14 + Math.random() * 0.10;
          vowelIdx = (vowelIdx + 1 + (Math.random() > 0.72 ? 1 : 0)) % VOWEL_SEQ.length;
          activeVowel = VOWEL_SEQ[vowelIdx];
          syllablePeak = 0.65 + Math.random() * 0.35;
          syllablesInWord -= 1;
          if (syllablesInWord <= 0) {
            pauseTimer = 0.12 + Math.random() * 0.14;
            syllablesInWord = 2 + Math.floor(Math.random() * 3);
          }
        }
        const p = Math.min(1, syllableTimer / Math.max(0.05, syllableDuration));
        const envelope = Math.pow(Math.sin(p * Math.PI), 1.35) * syllablePeak;
        const cap = MOUTH_CAPS[activeVowel] || 0.38;
        const openWeight = Math.min(cap, cap * envelope * (baseAmplitude / 0.55));
        mouthKeys.forEach((k) => { exprTarget[k] = k === activeVowel ? openWeight : 0; });
      }
    } else {
      mouthKeys.forEach((k) => { exprTarget[k] = 0; });
    }

    const em = vrm && vrm.expressionManager;
    if (em) {
      Object.keys(exprTarget).forEach((k) => {
        const isMouth = Boolean(MOUTH_CAPS[k]);
        const rate = Math.min(1, dt * (isMouth ? 22 : 12));
        exprCurrent[k] += (exprTarget[k] - exprCurrent[k]) * rate;
        applySafe(em, k, exprCurrent[k]);
      });
    }
  };

  return {
    exprTarget,
    setCueListener,
    setTimeline,
    setSpeaking,
    setAmplitude,
    setEmotion,
    setExpression,
    getIsSpeaking: () => isSpeaking,
    update,
  };
};
`;
