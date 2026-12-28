/**
 * Natural human-like live conversation turn engine for FlowOS AI Calling Agent.
 * Uses backend /api/assistant/call-turn with safe offline fallback, echo-gated
 * speakerphone turn-taking, maxCallDurationSec safety cap, and 12s silence wrap-up.
 */

export const SILENCE_HANGUP_MS = 12000;

export const buildOfflineFallbackTurn = ({ direction, callerName, userName, goal, turnCount, maxTurns }) => {
  const wrap = turnCount >= maxTurns - 1;
  if (wrap) {
    return {
      ok: true,
      reply: `Theek hai ${callerName} ji, main ${userName} ko bata dunga. Take care, bye!`,
      shouldHangup: true,
      summaryBullet: "Wrapped up politely (offline fallback).",
    };
  }
  if (turnCount === 0) {
    const line = direction === "outbound" && goal
      ? `Namaste ${callerName} ji, main ${userName} ka assistant bol raha hoon. Unhone kaha hai: ${goal}.`
      : `Hello namaste! Main ${userName} ka assistant bol raha hoon. Batayein kya message dena hai?`;
    return { ok: true, reply: line, shouldHangup: false, summaryBullet: line.slice(0, 120) };
  }
  return {
    ok: true,
    reply: `Ji bilkul, maine note kar liya. Main ${userName} ko bol dunga. Aur kuch batana tha?`,
    shouldHangup: false,
    summaryBullet: "Message noted politely.",
  };
};

export const requestCallTurn = async (payload, { apiPostFn = null } = {}) => {
  if (typeof apiPostFn === "function") {
    try {
      const res = await apiPostFn("/api/assistant/call-turn", payload, { timeout: 6000 });
      const data = res?.data || res;
      if (data?.reply) {
        return {
          ok: true,
          reply: String(data.reply).trim(),
          shouldHangup: Boolean(data.shouldHangup),
          summaryBullet: String(data.summaryBullet || "").trim(),
        };
      }
    } catch { /* fall through to polite offline turn */ }
  }
  return buildOfflineFallbackTurn({
    direction: payload.direction,
    callerName: payload.callerName,
    userName: payload.userName,
    goal: payload.goal,
    turnCount: Array.isArray(payload.transcriptHistory) ? payload.transcriptHistory.length : 0,
    maxTurns: payload.maxTurns || 8,
  });
};

export const createCallConversationRunner = ({
  direction = "inbound",
  callerName = "Caller",
  userName = "Ayan",
  goal = "",
  prefs = {},
  speakFn = null,
  listenFn = null,
  hangupFn = null,
  apiPostFn = null,
  onTranscript = null,
  maxTurns = 8,
} = {}) => {
  let cancelled = false;
  const startedAt = Date.now();
  const transcript = [];
  const summaryBullets = [];
  const maxDurationMs = Math.max(30, Number(prefs.maxCallDurationSec) || 120) * 1000;

  const stop = () => { cancelled = true; };

  const run = async () => {
    let lastCallerText = "";
    let silenceSince = 0;
    let outcome = "handled";

    for (let turn = 0; turn < maxTurns; turn += 1) {
      if (cancelled) { outcome = "user_takeover"; break; }
      if (Date.now() - startedAt >= maxDurationMs) {
        const bye = `Maaf kijiyega, ab call rakh raha hoon. Main ${userName} ko bata dunga. Bye!`;
        transcript.push({ role: "assistant", text: bye });
        if (speakFn) await speakFn(bye);
        outcome = "max_duration";
        break;
      }

      const ai = await requestCallTurn(
        {
          direction,
          callerName,
          userName,
          goal,
          introTemplate: prefs.introTemplate || "",
          tone: prefs.tone || "warm",
          language: prefs.language || "hinglish",
          transcriptHistory: transcript,
          latestCallerText: lastCallerText,
          maxTurns,
        },
        { apiPostFn }
      );

      if (cancelled) { outcome = "user_takeover"; break; }
      if (ai.reply) {
        transcript.push({ role: "assistant", text: ai.reply });
        onTranscript?.(transcript);
        if (speakFn) await speakFn(ai.reply); // echo-gated: mic paused until TTS completes!
      }
      if (ai.summaryBullet) summaryBullets.push(ai.summaryBullet);
      if (ai.shouldHangup) { outcome = "completed"; break; }
      if (typeof listenFn !== "function") break;

      const heard = await listenFn();
      if (cancelled) { outcome = "user_takeover"; break; }
      const heardText = String(heard?.text || "").trim();
      if (!heardText) {
        if (!silenceSince) silenceSince = Date.now();
        if (Date.now() - silenceSince >= SILENCE_HANGUP_MS) {
          const bye = `Lagta hai awaaz nahi aa rahi hai. Main ${userName} ko call karne bol dunga. Bye!`;
          transcript.push({ role: "assistant", text: bye });
          if (speakFn) await speakFn(bye);
          outcome = "silence_hangup";
          break;
        }
        continue;
      }
      silenceSince = 0;
      lastCallerText = heardText;
      transcript.push({ role: "caller", text: heardText });
      onTranscript?.(transcript);
    }

    if (!cancelled && outcome !== "user_takeover" && typeof hangupFn === "function") {
      try { await hangupFn(); } catch { /* safe ignore */ }
    }

    return {
      ok: true,
      outcome,
      durationSec: Math.round((Date.now() - startedAt) / 1000),
      summary: summaryBullets.filter(Boolean).join(" ") || `Handled ${direction} call with ${callerName}.`,
      transcript,
    };
  };

  return { run, stop, getTranscript: () => transcript };
};
