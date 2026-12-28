import { GoogleGenerativeAI } from "@google/generative-ai";
import { TEXT_MODEL_PRIMARY, TEXT_MODEL_FALLBACKS } from "../../config/aiModels.js";
import { runWithHedgedChain } from "../hedgedRunner.js";

/**
 * Natural Indian human-etiquette AI Calling Agent turn generator.
 * Keeps replies warm, crisp (1-2 spoken sentences), honest (never invents promises),
 * and signals shouldHangup + summaryBullet cleanly.
 */
const parseCallTurnJson = (raw = "") => {
  const cleaned = String(raw || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    const obj = JSON.parse(cleaned);
    return {
      reply: String(obj?.reply || "").trim().slice(0, 260),
      shouldHangup: Boolean(obj?.shouldHangup),
      summaryBullet: String(obj?.summaryBullet || "").trim().slice(0, 180),
    };
  } catch {
    const m = cleaned.match(/"reply"\s*:\s*"([^"]*)"/);
    return {
      reply: (m?.[1] || cleaned.slice(0, 180) || "Theek hai, main unhe bata dunga. Take care, bye!").trim(),
      shouldHangup: false,
      summaryBullet: "",
    };
  }
};

export const generateCallTurnReply = async ({
  direction = "inbound",
  callerName = "Caller",
  userName = "Ayan",
  goal = "",
  introTemplate = "",
  tone = "warm",
  language = "hinglish",
  transcriptHistory = [],
  latestCallerText = "",
  maxTurns = 8,
} = {}) => {
  const turnCount = Array.isArray(transcriptHistory) ? transcriptHistory.length : 0;
  const shouldWrap = turnCount >= maxTurns - 1;
  const langRule = language === "en"
    ? "Speak in natural, warm English only."
    : "Speak in natural, polite Indian Roman Hinglish (zero Devanagari script!).";

  const prompt = [
    `You are ${userName}'s real, warm, polite phone assistant on a live SIM call.`,
    `Direction: ${direction === "outbound" ? "OUTBOUND (you called on behalf of user)" : "INBOUND (answering call for user)"}.`,
    `Other person: ${callerName}. Tone: ${tone}. ${langRule}`,
    goal ? `User's goal/message: "${goal}".` : "Goal: politely take a message and confirm urgency.",
    introTemplate && turnCount === 0 ? `Preferred opening style: "${introTemplate}".` : "",
    "Strict etiquette rules:",
    "- Reply in 1-2 short, crisp, natural spoken sentences (NEVER robotic AI speeches).",
    "- NEVER fabricate facts, prices, times, or promises not given by the user.",
    "- If caller asks something you don't know, say politely you will confirm with " + userName + " and get back.",
    shouldWrap
      ? "- This is the final turn: wrap up warmly, say goodbye naturally, and set shouldHangup=true."
      : "- Set shouldHangup=true ONLY when the message is clearly delivered/noted and both sides said bye.",
    `History (${turnCount} lines):\n${(transcriptHistory || []).slice(-6).map((t) => `${t.role}: ${t.text}`).join("\n") || "(call just connected)"}`,
    latestCallerText ? `Caller just said: "${latestCallerText}"` : "Generate your polite opening line.",
    'Return STRICT JSON ONLY: {"reply":"...","shouldHangup":false,"summaryBullet":"..."}',
  ].filter(Boolean).join("\n");

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const fallback = direction === "outbound" && goal
      ? `Namaste ${callerName} ji, main ${userName} ka assistant bol raha hoon. Unhone bataya hai: ${goal}.`
      : `Hello namaste! Main ${userName} ka assistant bol raha hoon. Batayein kya message dena hai?`;
    return { ok: true, reply: fallback, shouldHangup: shouldWrap, summaryBullet: fallback.slice(0, 140), model: "local_fallback" };
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const models = [...new Set([TEXT_MODEL_PRIMARY, ...(TEXT_MODEL_FALLBACKS || [])].filter(Boolean))];
  const { output, modelName } = await runWithHedgedChain({
    models,
    label: "call-turn",
    timeoutsMs: [4500, 5000],
    hedgeDelayMs: 2000,
    run: async (modelId) => {
      const m = genAI.getGenerativeModel({
        model: modelId,
        generationConfig: { maxOutputTokens: 256, temperature: 0.45 },
      });
      const r = await m.generateContent(prompt);
      return r?.response?.text?.() || "";
    },
  });

  const parsed = parseCallTurnJson(output);
  return { ok: true, ...parsed, model: modelName };
};
