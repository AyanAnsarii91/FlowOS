/**
 * FlowOS 3D Avatar Emote Catalog — single source of truth for EmotesModal,
 * AvatarCustomizationScreen, voice alias routing, and WebView pose metadata.
 * Pure JS (zero RN/Three.js deps, directly unit-testable in Node).
 */

export const EMOTE_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "flirty", label: "Flirty" },
  { id: "actions", label: "Actions" },
  { id: "social", label: "PUBG / Fun" },
  { id: "stunts", label: "Stunts" },
];

export const EMOTE_CATALOG = [
  // ── Flirty & Cute ─────────────────────────────────────────────
  {
    id: "wink_left", label: "Wink Left", emoji: "😉", category: "flirty",
    durationMs: 1450, loopable: false, flirty: true, physics: false,
    usesBones: ["head", "neck", "leftUpperArm", "leftLowerArm", "leftHand"],
    expression: { blinkLeft: 1.0, happy: 0.42 }, lockBlink: "left",
    voiceAliases: ["left wink", "left aankh maaro", "left aankh maro", "baai aankh"],
  },
  {
    id: "wink_right", label: "Wink Right", emoji: "😉", category: "flirty",
    durationMs: 1450, loopable: false, flirty: true, physics: false,
    usesBones: ["head", "neck", "rightUpperArm", "rightLowerArm", "rightHand"],
    expression: { blinkRight: 1.0, happy: 0.42 }, lockBlink: "right",
    voiceAliases: ["right wink", "right aankh maaro", "right aankh maro", "daai aankh"],
  },
  {
    id: "flying_kiss", label: "Flying Kiss", emoji: "😘", category: "flirty",
    durationMs: 2200, loopable: false, flirty: true, physics: false,
    usesBones: ["head", "chest", "rightUpperArm", "rightLowerArm", "rightHand"],
    expression: { blinkRight: 1.0, happy: 0.46 }, lockBlink: "right",
    voiceAliases: ["flying kiss", "blow kiss", "kiss bhejo", "chumma"],
  },
  {
    id: "shy_smile", label: "Shy Smile", emoji: "☺️", category: "flirty",
    durationMs: 2200, loopable: false, flirty: true, physics: false,
    usesBones: ["head", "spine", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"],
    expression: { happy: 0.36, relaxed: 0.35 },
    voiceAliases: ["shy", "sharmao", "blush", "cute smile", "shy smile"],
  },
  {
    id: "finger_heart", label: "Heart Pose", emoji: "🫶", category: "flirty",
    durationMs: 2100, loopable: false, flirty: true, physics: false,
    usesBones: ["head", "chest", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm", "fingers"],
    expression: { happy: 0.44 },
    voiceAliases: ["heart", "finger heart", "dil", "heart hands", "pyaar"],
  },
  {
    id: "peace", label: "Peace Sign", emoji: "✌️", category: "flirty",
    durationMs: 1900, loopable: false, flirty: true, physics: false,
    usesBones: ["head", "rightUpperArm", "rightLowerArm", "rightHand", "fingers"],
    expression: { happy: 0.42, blinkLeft: 0.85 }, lockBlink: "left",
    voiceAliases: ["peace", "victory", "pose", "v sign", "selfie pose"],
  },

  // ── Actions & Greetings ───────────────────────────────────────
  {
    id: "wave", label: "Wave", emoji: "👋", category: "actions",
    durationMs: 2100, loopable: false, flirty: false, physics: false,
    usesBones: ["head", "rightUpperArm", "rightLowerArm", "rightHand"],
    expression: { happy: 0.32 },
    voiceAliases: ["wave", "hi bolo", "bye bolo", "hello wave", "haath hilao"],
  },
  {
    id: "raise_hand", label: "Raise Hand", emoji: "🙋", category: "actions",
    durationMs: 2200, loopable: false, flirty: false, physics: false,
    usesBones: ["head", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"],
    expression: { happy: 0.25 },
    voiceAliases: ["raise hand", "haath uthao", "hath uthao", "hands up"],
  },
  {
    id: "nod_yes", label: "Nod Yes", emoji: "🙂", category: "actions",
    durationMs: 1200, loopable: false, flirty: false, physics: false,
    usesBones: ["head", "neck"],
    expression: { happy: 0.22 },
    voiceAliases: ["nod", "haan bolo", "sir hilao", "agree"],
  },
  {
    id: "shake_no", label: "Shake No", emoji: "🙅", category: "actions",
    durationMs: 1250, loopable: false, flirty: false, physics: false,
    usesBones: ["head", "neck"],
    expression: { sad: 0.16 },
    voiceAliases: ["shake head", "na bolo", "mana karo", "nahi"],
  },
  {
    id: "bow", label: "Bow", emoji: "🙇", category: "actions",
    durationMs: 1950, loopable: false, flirty: false, physics: false,
    usesBones: ["spine", "chest", "head", "leftUpperArm", "rightUpperArm"],
    expression: { relaxed: 0.28 },
    voiceAliases: ["bow", "jhuk jao", "namaste", "respect"],
  },
  {
    id: "shrug", label: "Shrug", emoji: "🤷", category: "actions",
    durationMs: 1700, loopable: false, flirty: false, physics: false,
    usesBones: ["leftShoulder", "rightShoulder", "leftLowerArm", "rightLowerArm", "head"],
    expression: { Surprised: 0.18 },
    voiceAliases: ["shrug", "pata nahi", "kya pata"],
  },
  {
    id: "think_chin", label: "Think", emoji: "🤔", category: "actions",
    durationMs: 2400, loopable: false, flirty: false, physics: false,
    usesBones: ["head", "spine", "rightUpperArm", "rightLowerArm", "rightHand"],
    expression: { neutral: 1 },
    voiceAliases: ["think", "socho", "thinking pose"],
  },
  {
    id: "cross_arms", label: "Cross Arms", emoji: "😌", category: "actions",
    durationMs: 2600, loopable: true, flirty: false, physics: false,
    usesBones: ["chest", "head", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"],
    expression: { relaxed: 0.25 },
    voiceAliases: ["cross arms", "haath baandho", "attitude", "boss pose"],
  },

  // ── PUBG / Fun Social Emotes ──────────────────────────────────
  {
    id: "salute", label: "Salute", emoji: "🫡", category: "social",
    durationMs: 1950, loopable: false, flirty: false, physics: false,
    usesBones: ["spine", "head", "rightUpperArm", "rightLowerArm", "rightHand"],
    expression: { neutral: 1 },
    voiceAliases: ["salute", "salam", "salaam", "fauj salute"],
  },
  {
    id: "clap", label: "Clap", emoji: "👏", category: "social",
    durationMs: 2200, loopable: true, flirty: false, physics: false,
    usesBones: ["chest", "head", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"],
    expression: { happy: 0.36 },
    voiceAliases: ["clap", "applause", "taali", "tali bajao", "bravo"],
  },
  {
    id: "thumbs_up", label: "Thumbs Up", emoji: "👍", category: "social",
    durationMs: 1750, loopable: false, flirty: false, physics: false,
    usesBones: ["head", "rightUpperArm", "rightLowerArm", "rightHand", "fingers"],
    expression: { happy: 0.34 },
    voiceAliases: ["thumbs up", "nice", "good job", "badhiya", "shabash"],
  },
  {
    id: "cheer_pump", label: "Cheer", emoji: "🎉", category: "social",
    durationMs: 2000, loopable: false, flirty: false, physics: false,
    usesBones: ["hips", "spine", "head", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"],
    expression: { happy: 0.48 },
    voiceAliases: ["cheer", "hurray", "celebrate", "party", "jeet gaye"],
  },
  {
    id: "dance_groove", label: "Dance", emoji: "💃", category: "social",
    durationMs: 3600, loopable: true, flirty: false, physics: false,
    usesBones: ["hips", "spine", "chest", "head", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"],
    expression: { happy: 0.44 },
    voiceAliases: ["dance", "naacho", "nacho", "groove", "vibing"],
  },
  {
    id: "facepalm", label: "Facepalm", emoji: "🤦", category: "social",
    durationMs: 2000, loopable: false, flirty: false, physics: false,
    usesBones: ["spine", "head", "rightUpperArm", "rightLowerArm", "rightHand"],
    expression: { sad: 0.28 },
    voiceAliases: ["facepalm", "oh no", "arrey yaar", "galti ho gayi"],
  },
  {
    id: "laugh_bounce", label: "Laugh", emoji: "😄", category: "social",
    durationMs: 2100, loopable: false, flirty: false, physics: false,
    usesBones: ["hips", "chest", "head", "leftUpperArm", "rightUpperArm"],
    expression: { happy: 0.55 },
    voiceAliases: ["laugh", "hanso", "haso", "lol", "funny"],
  },
  {
    id: "sad_pout", label: "Pout", emoji: "🥺", category: "social",
    durationMs: 2200, loopable: false, flirty: false, physics: false,
    usesBones: ["spine", "head", "leftShoulder", "rightShoulder"],
    expression: { sad: 0.45 },
    voiceAliases: ["sad", "pout", "udaas", "cry", "ro do"],
  },
  {
    id: "flex_muscle", label: "Flex", emoji: "💪", category: "social",
    durationMs: 2100, loopable: false, flirty: false, physics: false,
    usesBones: ["chest", "head", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"],
    expression: { happy: 0.28 },
    voiceAliases: ["flex", "muscle", "strong", "power", "bicep"],
  },

  // ── Calculated-Physics Stunts ─────────────────────────────────
  {
    id: "jump", label: "Jump", emoji: "🦘", category: "stunts",
    durationMs: 1150, loopable: false, flirty: false, physics: true,
    usesBones: ["hips", "spine", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "leftUpperArm", "rightUpperArm"],
    expression: { happy: 0.36 },
    voiceAliases: ["jump", "koodo", "kudo", "uchlo", "hop"],
  },
  {
    id: "backflip", label: "Backflip", emoji: "🤸", category: "stunts",
    durationMs: 1390, loopable: false, flirty: false, physics: true,
    usesBones: ["hips", "spine", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "leftUpperArm", "rightUpperArm"],
    expression: { happy: 0.44, Surprised: 0.22 },
    voiceAliases: ["backflip", "back flip", "peeche flip", "ulta flip"],
  },
  {
    id: "frontflip", label: "Frontflip", emoji: "🌀", category: "stunts",
    durationMs: 1390, loopable: false, flirty: false, physics: true,
    usesBones: ["hips", "spine", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "leftUpperArm", "rightUpperArm"],
    expression: { happy: 0.44, Surprised: 0.22 },
    voiceAliases: ["frontflip", "front flip", "aage flip", "seedha flip"],
  },
  {
    id: "spin_360", label: "360 Spin", emoji: "🔄", category: "stunts",
    durationMs: 770, loopable: false, flirty: false, physics: true,
    usesBones: ["hips", "spine", "leftUpperLeg", "rightUpperLeg", "leftUpperArm", "rightUpperArm"],
    expression: { happy: 0.38 },
    voiceAliases: ["spin", "360 spin", "ghoom jao", "ghum jao", "twirl", "pirouette"],
  },
];

export const EMOTE_BY_ID = Object.fromEntries(EMOTE_CATALOG.map((e) => [e.id, e]));

export const getEmoteById = (id) => EMOTE_BY_ID[String(id || "").toLowerCase()] || null;

export const filterEmotes = ({ category = "all", query = "" } = {}) => {
  const q = String(query || "").trim().toLowerCase();
  return EMOTE_CATALOG.filter((e) => {
    if (category && category !== "all" && e.category !== category) return false;
    if (!q) return true;
    return (
      e.label.toLowerCase().includes(q) ||
      e.id.toLowerCase().includes(q) ||
      e.category.toLowerCase().includes(q) ||
      e.voiceAliases.some((a) => a.toLowerCase().includes(q))
    );
  });
};

/** Compact metadata blob embedded into the WebView (no wasted UI strings/emojis). */
const WEBVIEW_META = Object.fromEntries(
  EMOTE_CATALOG.map((e) => [
    e.id,
    {
      durationMs: e.durationMs,
      loopable: e.loopable,
      flirty: e.flirty,
      physics: e.physics,
      lockBlink: e.lockBlink || null,
      expression: e.expression || null,
    },
  ])
);

export const EMOTE_CATALOG_META_JS = `const EMOTE_CATALOG_META = ${JSON.stringify(WEBVIEW_META)};`;
