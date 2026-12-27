/**
 * Pure JS EN + Roman Hinglish voice command matcher & casual realtime auto-emote engine.
 * Zero RN/store deps — safe to import from localIntentRouter, offline flows, and Node tests.
 */

const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const FLIRTY_EMOTES = new Set(["wink_left", "wink_right", "flying_kiss", "shy_smile", "finger_heart", "peace"]);

let lastAutoEmoteAt = 0;
export const AUTO_EMOTE_COOLDOWN_MS = 8000;

export const resetAutoEmoteCooldown = () => { lastAutoEmoteAt = 0; };

/**
 * Matches direct user voice commands in English + Roman Hinglish (zero-LLM fast-path).
 * Returns { emote, side?, label, reply } or null.
 */
export const matchVoiceEmote = (transcript) => {
  const t = norm(transcript);
  if (!t || t.length > 64) return null;

  // Guard: never hijack normal app/search commands
  if (/\b(open|kholo|khol|search|install|download|whatsapp|instagram|youtube|playstore|delete|file|folder|alarm)\b/.test(t)) {
    return null;
  }

  // Wink (left / right / unspecified)
  if (/\b(left\s+wink|wink\s+left|left\s+aankh\s+maa?ro|baai\s+aankh|bayan\s+aankh|left\s+eye\s+wink)\b/.test(t)) {
    return { emote: "wink_left", label: "Wink Left", reply: "Lo, left aankh maar di!" };
  }
  if (/\b(right\s+wink|wink\s+right|right\s+aankh\s+maa?ro|daai\s+aankh|dayan\s+aankh|right\s+eye\s+wink)\b/.test(t)) {
    return { emote: "wink_right", label: "Wink Right", reply: "Lo, right aankh maar di!" };
  }
  if (/\b(ek\s+aankh\s+maa?ro|aankh\s+maa?ro|wink\s+karo|wink)\b/.test(t)) {
    return { emote: "wink_left", label: "Wink", reply: "Wink kar diya!" };
  }

  // Raise hand (left / right / both)
  if (/\b(raise\s+(?:your\s+)?(?:both\s+)?hands?|dono\s+haath\s+uthao|hands\s+up|haath\s+uthao|hath\s+uthao)\b/.test(t)) {
    const side = /\bleft\b|\bbaaya|\bbaai\b/.test(t) ? "left" : /\bboth\b|\bdono\b/.test(t) ? "both" : "right";
    return { emote: "raise_hand", side, label: "Raise Hand", reply: side === "both" ? "Dono haath utha diye!" : "Haath utha diya!" };
  }

  // Physics stunts
  if (/\b(back\s*flip|peeche\s+flip|ulta\s+flip)\b/.test(t)) {
    return { emote: "backflip", label: "Backflip", reply: "Dekho mera backflip!" };
  }
  if (/\b(front\s*flip|aage\s+flip|seedha\s+flip)\b/.test(t)) {
    return { emote: "frontflip", label: "Frontflip", reply: "Dekho mera frontflip!" };
  }
  if (/\b(jump\s+karo|jump|koodo|kudo|uchlo|do\s+a\s+jump|hop)\b/.test(t)) {
    return { emote: "jump", label: "Jump", reply: "Hop!" };
  }
  if (/\b(360\s*spin|spin\s+karo|spin|ghoom\s+jao|ghum\s+jao|twirl|pirouette)\b/.test(t)) {
    return { emote: "spin_360", label: "360 Spin", reply: "Ek full spin!" };
  }

  // Flirty & cute
  if (/\b(flying\s+kiss|blow\s+kiss|kiss\s+bhejo|chumma)\b/.test(t)) {
    return { emote: "flying_kiss", label: "Flying Kiss", reply: "Lo ek flying kiss!" };
  }
  if (/\b(finger\s+heart|heart\s+pose|dil\s+banao|heart\s+hands)\b/.test(t)) {
    return { emote: "finger_heart", label: "Heart Pose", reply: "Yeh raha heart pose!" };
  }
  if (/\b(peace\s+sign|peace\s+pose|victory\s+pose|v\s+sign|^peace$)\b/.test(t)) {
    return { emote: "peace", label: "Peace Sign", reply: "Peace!" };
  }
  if (/\b(shy\s+smile|sharmao|blush)\b/.test(t)) {
    return { emote: "shy_smile", label: "Shy Smile", reply: "Aise mat kaho, sharam aa gayi." };
  }

  // Actions & PUBG / Social
  if (/\b(salute|salam|salaam)\b/.test(t)) {
    return { emote: "salute", label: "Salute", reply: "Salute!" };
  }
  if (/\b(wave\s+karo|wave|haath\s+hilao)\b/.test(t)) {
    return { emote: "wave", label: "Wave", reply: "Hey there!" };
  }
  if (/\b(clap|taali|tali\s+bajao|applause)\b/.test(t)) {
    return { emote: "clap", label: "Clap", reply: "Taali baj rahi hai!" };
  }
  if (/\b(dance\s+karo|dance|naacho|nacho|groove)\b/.test(t)) {
    return { emote: "dance_groove", label: "Dance", reply: "Chalo thoda dance!" };
  }
  if (/\b(bow\s+karo|bow|jhuk\s+jao)\b/.test(t)) {
    return { emote: "bow", label: "Bow", reply: "Respect!" };
  }
  if (/\b(shrug|pata\s+nahi)\b/.test(t)) {
    return { emote: "shrug", label: "Shrug", reply: "Mujhe kya pata!" };
  }
  if (/\b(facepalm|face\s+palm)\b/.test(t)) {
    return { emote: "facepalm", label: "Facepalm", reply: "Oh no, facepalm!" };
  }
  if (/\b(cross\s+arms|haath\s+baandho)\b/.test(t)) {
    return { emote: "cross_arms", label: "Cross Arms", reply: "Boss mode on." };
  }
  if (/\b(thumbs\s+up|shabash)\b/.test(t)) {
    return { emote: "thumbs_up", label: "Thumbs Up", reply: "Awesome!" };
  }
  if (/\b(flex\s+karo|flex|bicep)\b/.test(t)) {
    return { emote: "flex_muscle", label: "Flex", reply: "Full power!" };
  }
  if (/\b(cheer\s+karo|cheer|celebrate)\b/.test(t)) {
    return { emote: "cheer_pump", label: "Cheer", reply: "Woohoo!" };
  }
  if (/\b(nod\s+yes|sir\s+hilao)\b/.test(t)) {
    return { emote: "nod_yes", label: "Nod Yes", reply: "Haan!" };
  }
  if (/\b(shake\s+no|na\s+bolo)\b/.test(t)) {
    return { emote: "shake_no", label: "Shake No", reply: "Bilkul nahi." };
  }

  return null;
};

/**
 * Picks a tasteful casual emote for a conversational reply, honoring flirtyLevel & cooldown.
 * Never fires flirty emotes when flirtyLevel === "off".
 */
export const pickAutoEmoteForReply = ({
  userText = "",
  replyText = "",
  prefs = {},
  nowMs = Date.now(),
  rng = Math.random,
} = {}) => {
  if (prefs?.autoEmoteOnReply === false) return null;
  if (nowMs - lastAutoEmoteAt < AUTO_EMOTE_COOLDOWN_MS) return null;

  const flirtyLevel = prefs?.flirtyLevel || "subtle";
  const u = norm(userText);
  const r = norm(replyText);
  const both = `${u} ${r}`;

  let candidate = null;
  if (/\b(hi|hello|hey|namaste|good morning|good evening)\b/.test(u)) {
    candidate = rng() < 0.25 ? "salute" : "wave";
  } else if (/\b(cute|smart|awesome|best|love you|pyaari|khubsurat|sweet|beautiful|gorgeous|crush)\b/.test(u)) {
    if (flirtyLevel === "off") candidate = "thumbs_up";
    else if (flirtyLevel === "subtle") candidate = rng() < 0.5 ? "shy_smile" : "wink_left";
    else candidate = rng() < 0.38 ? "flying_kiss" : rng() < 0.7 ? "wink_right" : "finger_heart";
  } else if (/\b(congrats|success|done|completed|shabash|well done|bravo|great job|jeet)\b/.test(both)) {
    candidate = rng() < 0.14 ? "spin_360" : rng() < 0.55 ? "thumbs_up" : "clap";
  } else if (/\b(error|failed|couldn t|nahi mila|sorry|oops|galti)\b/.test(both)) {
    candidate = rng() < 0.5 ? "shrug" : "facepalm";
  } else if (/\b(haha|hehe|lol|funny|mazaak|joke)\b/.test(both)) {
    candidate = "laugh_bounce";
  }

  if (!candidate) return null;
  if (flirtyLevel === "off" && FLIRTY_EMOTES.has(candidate)) return null;

  lastAutoEmoteAt = nowMs;
  return candidate;
};
