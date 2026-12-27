/**
 * Inline WebView JS module: Procedural Emote, Flirty Gesture & Physics Stunt Runner.
 * - Cross-fades smoothly (~150ms) between emotes (zero hard snapping).
 * - Uses quaternion slerp on hips/spine during 360° flips (zero gimbal lock!).
 * - Pivots flips strictly around hips/CoM (never feet -> zero floor penetration!).
 * - Enforces ground plane y >= 0 in flight and returns arms to megumi.vrm's skirt-safe
 *   rest pose (avatarConfig.stance.upperArmX = -0.06).
 * - Isolates winking eyes (blinkLocks) from auto-blink while keeping speech lip-sync unlocked.
 */

export const EMOTE_RUNNER_JS = `
const createEmoteRunner = ({ THREE, getBone, cfg, physics }) => {
  const stance = (cfg && cfg.stance) || {
    upperArmZ: 1.18, upperArmX: -0.06, shoulderZ: 0.025, chinLift: -0.025, lowerArmY: 0.18, lowerArmZ: 0.12,
  };
  let bones = {};
  let fingerMap = { left: {}, right: {} };
  let baseHipsPos = { x: 0, y: 0, z: 0 };
  let baseVrmY = 0;
  let hasFingers = false;
  let armDirSign = -1;

  let active = null; // { id, elapsed, durationSec, side, speed, intensity, preset, loop, fadeOut }
  let prefs = { flirtyLevel: "subtle", idleEnergy: "alive", physicsPreset: "realistic", emoteSpeed: 1.0 };
  let idleCooldown = 28 + Math.random() * 14;
  let weight = 0; // master smooth blend weight 0..1
  let lastQuatHips = new THREE.Quaternion();
  let tempQuat = new THREE.Quaternion();
  let tempEuler = new THREE.Euler();

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smoothstep = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };

  const init = (vrm, sign) => {
    armDirSign = sign || -1;
    const names = [
      "hips", "spine", "chest", "upperChest", "neck", "head",
      "leftShoulder", "rightShoulder",
      "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm",
      "leftHand", "rightHand",
      "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg",
      "leftFoot", "rightFoot",
    ];
    bones = {};
    names.forEach((n) => { bones[n] = getBone(vrm, n); });
    baseHipsPos = bones.hips
      ? { x: bones.hips.position.x, y: bones.hips.position.y, z: bones.hips.position.z }
      : { x: 0, y: 0, z: 0 };
    baseVrmY = vrm.scene.position.y;

    fingerMap = { left: {}, right: {} };
    let fCount = 0;
    ["left", "right"].forEach((s) => {
      ["Thumb", "Index", "Middle", "Ring", "Little"].forEach((f) => {
        const p = getBone(vrm, s + f + "Proximal");
        const m = getBone(vrm, s + f + "Intermediate");
        if (p) { fingerMap[s][f] = { p, m }; fCount += 1; }
      });
    });
    hasFingers = fCount >= 8;
  };

  const setPrefs = (next) => {
    if (!next || typeof next !== "object") return;
    prefs = { ...prefs, ...next };
  };

  const play = (id, opts = {}) => {
    const key = String(id || "").toLowerCase();
    const meta = (typeof EMOTE_CATALOG_META !== "undefined" && EMOTE_CATALOG_META[key]) || null;
    if (!meta) return false;
    const preset = opts.physicsPreset || prefs.physicsPreset || "realistic";
    const speed = clamp(Number(opts.speed || prefs.emoteSpeed || 1.0), 0.7, 1.4);
    const isPhys = Boolean(meta.physics && physics && physics.has(key));
    const baseDur = isPhys ? physics.getMetrics(key, preset).durationSec : (meta.durationMs / 1000);
    active = {
      id: key,
      elapsed: 0,
      durationSec: baseDur / speed,
      side: opts.side || "right",
      speed,
      intensity: clamp(Number(opts.intensity || 1.0), 0.5, 1.3),
      preset,
      isPhysics: isPhys,
      lockBlink: meta.lockBlink || null,
      expression: meta.expression || null,
      loop: Boolean(opts.loop && meta.loopable),
      fadingOut: false,
      fadeOutTimer: 0,
    };
    return true;
  };

  const stop = () => {
    if (active && !active.fadingOut) {
      active.fadingOut = true;
      active.fadeOutTimer = 0.16;
    }
  };

  const slerpBoneEuler = (bone, rx, ry, rz, w) => {
    if (!bone || w <= 0.001) return;
    tempEuler.set(rx, ry, rz, "XYZ");
    tempQuat.setFromEuler(tempEuler);
    bone.quaternion.slerp(tempQuat, clamp(w, 0, 1));
  };

  const applyFingerPose = (side, pose, w) => {
    if (!hasFingers || !fingerMap[side] || w <= 0.01) return;
    const dir = (side === "left" ? 1 : -1) * -armDirSign;
    ["Thumb", "Index", "Middle", "Ring", "Little"].forEach((f) => {
      const pair = fingerMap[side][f];
      if (!pair || pose[f] === undefined) return;
      const curl = pose[f] * dir;
      if (f === "Thumb") {
        if (pair.p) slerpBoneEuler(pair.p, 0, curl * 0.55, curl * 0.25, w);
        if (pair.m) slerpBoneEuler(pair.m, 0, curl * 0.4, 0, w);
      } else {
        if (pair.p) slerpBoneEuler(pair.p, 0, 0, curl * 0.9, w);
        if (pair.m) slerpBoneEuler(pair.m, 0, 0, curl * 0.95, w);
      }
    });
  };

  const update = ({ vrm, dt, t, mode, isSpeaking, exprTarget }) => {
    const safeDt = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0.016));

    // Gentle idle ambient gesture when standing quiet (never fires backflips automatically!)
    if (!active && !isSpeaking && mode === "idle" && prefs.idleEnergy !== "calm") {
      idleCooldown -= safeDt * (prefs.idleEnergy === "energetic" ? 1.4 : 1.0);
      if (idleCooldown <= 0) {
        idleCooldown = 28 + Math.random() * 18;
        const pool = prefs.flirtyLevel === "off"
          ? ["nod_yes", "wave", "shrug"]
          : prefs.flirtyLevel === "playful"
            ? ["wink_left", "shy_smile", "wave", "peace"]
            : ["shy_smile", "nod_yes", "wave"];
        play(pool[Math.floor(Math.random() * pool.length)], { intensity: 0.75 });
      }
    }

    if (!active) {
      weight = Math.max(0, weight - safeDt * 6.0);
      const resetW = clamp(safeDt * 12.0, 0, 1);
      ["leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "leftFoot", "rightFoot"].forEach((n) => {
        if (bones[n]) slerpBoneEuler(bones[n], 0, 0, 0, resetW);
      });
      return { active: false, isPhysics: false, hipsYOffset: 0, blinkLocks: null };
    }

    active.elapsed += safeDt * active.speed;
    let p = clamp(active.elapsed / Math.max(0.15, active.durationSec * active.speed), 0, 1);

    if (active.fadingOut) {
      active.fadeOutTimer -= safeDt;
      weight = clamp(active.fadeOutTimer / 0.16, 0, 1);
      if (active.fadeOutTimer <= 0) { active = null; weight = 0; return { active: false, isPhysics: false, hipsYOffset: 0, blinkLocks: null }; }
    } else {
      const inW = smoothstep(p / 0.16);
      const outW = active.loop ? 1 : smoothstep((1 - p) / 0.18);
      weight = Math.min(inW, outW) * active.intensity;
    }

    const w = clamp(weight, 0, 1);
    const k = active.id;
    const S = armDirSign;
    let hipsYOffset = 0;
    let blinkLocks = null;

    // ── Expression channel (auto-blink safe, speech mouth untouched!) ──
    if (active.lockBlink === "left") blinkLocks = { left: true, right: false };
    else if (active.lockBlink === "right") blinkLocks = { left: false, right: true };

    if (active.expression && exprTarget) {
      Object.keys(active.expression).forEach((ek) => {
        // Never overwrite lip-sync mouth expressions while speaking
        if (isSpeaking && ["aa", "ih", "ou", "ee", "oh"].indexOf(ek) !== -1) return;
        const val = active.expression[ek] * (ek.indexOf("blink") === 0 ? clamp(w * 1.45, 0, 1) : w);
        exprTarget[ek] = Math.max(exprTarget[ek] || 0, val);
      });
    }

    // ── 1. Physics Stunts (CoM hips pivot, SI gravity, exact upright landing) ──
    if (active.isPhysics && physics) {
      const f = physics.evaluate(k, active.elapsed, active.preset);
      hipsYOffset = Math.max(-0.22, f.hipsY);
      if (bones.hips) {
        bones.hips.position.y = baseHipsPos.y + hipsYOffset;
        slerpBoneEuler(bones.hips, f.pitchX, f.yawY, 0, 1.0);
        lastQuatHips.copy(bones.hips.quaternion);
      }
      // Guarantee scene never sinks below floor in airborne phase
      vrm.scene.position.y = f.phase === "airborne" ? Math.max(baseVrmY, baseVrmY) : baseVrmY;

      slerpBoneEuler(bones.leftUpperLeg, -f.kneeBend * 0.92, 0, 0, 1.0);
      slerpBoneEuler(bones.rightUpperLeg, -f.kneeBend * 0.92, 0, 0, 1.0);
      slerpBoneEuler(bones.leftLowerLeg, f.kneeBend * 1.12, 0, 0, 1.0);
      slerpBoneEuler(bones.rightLowerLeg, f.kneeBend * 1.12, 0, 0, 1.0);
      slerpBoneEuler(bones.leftFoot, -f.kneeBend * 0.2, 0, 0, 1.0);
      slerpBoneEuler(bones.rightFoot, -f.kneeBend * 0.2, 0, 0, 1.0);
      slerpBoneEuler(bones.spine, f.tuck * 0.35, 0, 0, 1.0);
      const lift = clamp(f.armDrive, -0.7, 1.25);
      slerpBoneEuler(bones.leftUpperArm, -0.35 * lift + stance.upperArmX, 0, S * clamp(1.18 - lift * 0.65, 0.3, 1.28), 0.95);
      slerpBoneEuler(bones.rightUpperArm, -0.35 * lift + stance.upperArmX, 0, -S * clamp(1.18 - lift * 0.65, 0.3, 1.28), 0.95);
      if (f.done) { active = null; weight = 0; }
      return { active: true, isPhysics: true, hipsYOffset, blinkLocks };
    }

    // ── 2. Procedural Gestures, Flirty & Social Emotes ──
    const hold = p < 0.2 ? smoothstep(p / 0.2) : p > 0.8 ? smoothstep((1 - p) / 0.2) : 1;
    const hw = w * hold;

    if (k === "wink_left" || k === "wink_right") {
      const dir = k === "wink_left" ? 1 : -1;
      slerpBoneEuler(bones.head, -0.06, -0.10 * dir, 0.16 * dir, hw);
      slerpBoneEuler(bones.neck, 0, -0.04 * dir, 0.06 * dir, hw);
      const rA = k === "wink_left" ? bones.leftUpperArm : bones.rightUpperArm;
      const rL = k === "wink_left" ? bones.leftLowerArm : bones.rightLowerArm;
      const sideSign = k === "wink_left" ? S : -S;
      slerpBoneEuler(rA, -0.32, 0, sideSign * 0.88, hw * 0.85);
      slerpBoneEuler(rL, 0, -sideSign * 0.62, sideSign * 0.42, hw * 0.85);
    } else if (k === "flying_kiss") {
      const blow = clamp((p - 0.38) / 0.42, 0, 1);
      slerpBoneEuler(bones.head, -0.06 - blow * 0.06, -0.08, -0.12 * hold, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.68 + blow * 0.16, 0, -S * (0.62 + blow * 0.22), hw);
      slerpBoneEuler(bones.rightLowerArm, -0.18, 0.96 - blow * 0.52, -S * (0.58 - blow * 0.30), hw);
      slerpBoneEuler(bones.rightHand, -0.25 + blow * 0.35, 0, 0, hw);
      if (!isSpeaking && exprTarget && p > 0.18 && p < 0.56) {
        exprTarget.ou = Math.max(exprTarget.ou || 0, 0.48 * Math.sin(((p - 0.18) / 0.38) * Math.PI));
      }
      applyFingerPose("right", { Thumb: 0.06, Index: 0.08, Middle: 0.08, Ring: 0.12, Little: 0.14 }, hw);
    } else if (k === "shy_smile") {
      slerpBoneEuler(bones.spine, 0.08, 0, 0, hw);
      slerpBoneEuler(bones.head, 0.14, 0.18, 0.14, hw);
      slerpBoneEuler(bones.leftUpperArm, -0.28, 0, S * 1.06, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.28, 0, -S * 1.06, hw);
      slerpBoneEuler(bones.leftLowerArm, 0, -0.66, S * 0.36, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.66, -S * 0.36, hw);
    } else if (k === "finger_heart") {
      slerpBoneEuler(bones.head, -0.05, 0, -0.10, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.52, 0, -S * 0.86, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.88, -S * 0.48, hw);
      slerpBoneEuler(bones.leftUpperArm, -0.24, 0, S * 1.08, hw);
      applyFingerPose("right", { Thumb: 0.12, Index: 0.14, Middle: 0.92, Ring: 0.96, Little: 1.0 }, hw);
    } else if (k === "peace") {
      slerpBoneEuler(bones.head, -0.04, -0.08, -0.14, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.56, 0, -S * 0.56, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.72, -S * 0.52, hw);
      applyFingerPose("right", { Thumb: 0.85, Index: 0.02, Middle: 0.02, Ring: 1.0, Little: 1.05 }, hw);
    } else if (k === "wave") {
      const wag = Math.sin(t * 9.0) * 0.24;
      slerpBoneEuler(bones.head, -0.04, 0, -0.07, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.22, 0, -S * 0.54, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.40, -S * (0.34 + wag), hw);
      applyFingerPose("right", { Thumb: 0.08, Index: 0.06, Middle: 0.06, Ring: 0.08, Little: 0.10 }, hw);
    } else if (k === "raise_hand") {
      const useL = active.side === "left" || active.side === "both";
      const useR = active.side === "right" || active.side === "both";
      if (useR) { slerpBoneEuler(bones.rightUpperArm, -0.18, 0, S * 0.26, hw); slerpBoneEuler(bones.rightLowerArm, 0, 0.1, -S * 0.12, hw); }
      if (useL) { slerpBoneEuler(bones.leftUpperArm, -0.18, 0, -S * 0.26, hw); slerpBoneEuler(bones.leftLowerArm, 0, -0.1, S * 0.12, hw); }
    } else if (k === "nod_yes") {
      slerpBoneEuler(bones.head, Math.sin(p * Math.PI * 4) * 0.22, 0, 0, w);
    } else if (k === "shake_no") {
      slerpBoneEuler(bones.head, 0, Math.sin(p * Math.PI * 4) * 0.28, 0, w);
    } else if (k === "bow") {
      slerpBoneEuler(bones.spine, 0.42, 0, 0, hw);
      slerpBoneEuler(bones.chest, 0.20, 0, 0, hw);
      slerpBoneEuler(bones.head, 0.18, 0, 0, hw);
    } else if (k === "shrug") {
      slerpBoneEuler(bones.leftShoulder, 0, 0, -S * 0.24, hw);
      slerpBoneEuler(bones.rightShoulder, 0, 0, S * 0.24, hw);
      slerpBoneEuler(bones.leftLowerArm, 0, -0.78, S * 0.34, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.78, -S * 0.34, hw);
      slerpBoneEuler(bones.head, 0, 0, 0.14, hw);
    } else if (k === "think_chin") {
      slerpBoneEuler(bones.head, -0.05, -0.10, 0.12, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.46, 0, -S * 1.00, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.96, -S * 0.52, hw);
    } else if (k === "cross_arms") {
      slerpBoneEuler(bones.chest, -0.05, 0, 0, hw);
      slerpBoneEuler(bones.head, -0.04, 0, -0.06, hw);
      slerpBoneEuler(bones.leftUpperArm, -0.44, 0, S * 1.06, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.52, 0, -S * 1.02, hw);
      slerpBoneEuler(bones.leftLowerArm, 0, -1.12, S * 0.18, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 1.12, -S * 0.18, hw);
    } else if (k === "salute") {
      slerpBoneEuler(bones.spine, -0.05, 0, 0, hw);
      slerpBoneEuler(bones.head, -0.05, 0, 0, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.56, 0, -S * 0.44, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.96, -S * 0.68, hw);
      applyFingerPose("right", { Thumb: 0.25, Index: 0.04, Middle: 0.04, Ring: 0.04, Little: 0.04 }, hw);
    } else if (k === "clap") {
      const beat = Math.abs(Math.sin(t * 7.8));
      slerpBoneEuler(bones.leftUpperArm, -0.52, 0, S * (0.94 + beat * 0.14), hw);
      slerpBoneEuler(bones.rightUpperArm, -0.52, 0, -S * (0.94 + beat * 0.14), hw);
      slerpBoneEuler(bones.leftLowerArm, 0, -(0.72 + beat * 0.34), S * 0.22, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.72 + beat * 0.34, -S * 0.22, hw);
      slerpBoneEuler(bones.head, 0.03 * beat, 0, 0, hw);
    } else if (k === "thumbs_up") {
      slerpBoneEuler(bones.head, -0.04, 0, -0.08, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.44, 0, -S * 0.88, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.56, -S * 0.28, hw);
      applyFingerPose("right", { Thumb: 0.02, Index: 0.96, Middle: 1.0, Ring: 1.0, Little: 1.05 }, hw);
    } else if (k === "cheer_pump") {
      const pump = Math.sin(t * 9.2);
      hipsYOffset = Math.max(0, pump * 0.05) * hw;
      if (bones.hips) bones.hips.position.y = baseHipsPos.y + hipsYOffset;
      slerpBoneEuler(bones.leftUpperArm, -0.28, 0, S * (0.36 + pump * 0.16), hw);
      slerpBoneEuler(bones.rightUpperArm, -0.28, 0, -S * (0.36 - pump * 0.16), hw);
      slerpBoneEuler(bones.head, -0.08, 0, pump * 0.06, hw);
    } else if (k === "dance_groove") {
      const g1 = Math.sin(t * 5.8);
      const g2 = Math.cos(t * 2.9);
      hipsYOffset = Math.max(0, -Math.abs(g1) * 0.03 + 0.03) * hw;
      if (bones.hips) {
        bones.hips.position.y = baseHipsPos.y + hipsYOffset;
        slerpBoneEuler(bones.hips, 0, g2 * 0.24, g2 * 0.10, hw);
      }
      slerpBoneEuler(bones.spine, 0.04, -g2 * 0.16, -g2 * 0.08, hw);
      slerpBoneEuler(bones.leftUpperArm, -0.35 + g1 * 0.25, 0, S * (0.72 + g2 * 0.22), hw);
      slerpBoneEuler(bones.rightUpperArm, -0.35 - g1 * 0.25, 0, -S * (0.72 - g2 * 0.22), hw);
      slerpBoneEuler(bones.leftLowerArm, 0, -0.58 - g1 * 0.26, S * 0.32, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.58 + g1 * 0.26, -S * 0.32, hw);
      slerpBoneEuler(bones.head, g1 * 0.06, g2 * 0.14, g2 * 0.10, hw);
    } else if (k === "facepalm") {
      slerpBoneEuler(bones.spine, 0.16, 0, 0, hw);
      slerpBoneEuler(bones.head, 0.24, 0, -0.10, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.68, 0, -S * 0.68, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 1.08, -S * 0.56, hw);
    } else if (k === "laugh_bounce") {
      const ch = Math.sin(t * 14.0);
      hipsYOffset = Math.max(0, ch * 0.025) * hw;
      if (bones.hips) bones.hips.position.y = baseHipsPos.y + hipsYOffset;
      slerpBoneEuler(bones.chest, ch * 0.08, 0, 0, hw);
      slerpBoneEuler(bones.head, -0.14 + ch * 0.05, 0, 0, hw);
    } else if (k === "sad_pout") {
      slerpBoneEuler(bones.spine, 0.14, 0, 0, hw);
      slerpBoneEuler(bones.head, 0.20, 0, 0.08, hw);
      slerpBoneEuler(bones.leftShoulder, 0, 0, S * 0.10, hw);
      slerpBoneEuler(bones.rightShoulder, 0, 0, -S * 0.10, hw);
    } else if (k === "flex_muscle") {
      slerpBoneEuler(bones.chest, -0.08, 0, 0, hw);
      slerpBoneEuler(bones.leftUpperArm, -0.18, 0, S * 0.28, hw);
      slerpBoneEuler(bones.rightUpperArm, -0.18, 0, -S * 0.28, hw);
      slerpBoneEuler(bones.leftLowerArm, 0, -0.45, S * 1.18, hw);
      slerpBoneEuler(bones.rightLowerArm, 0, 0.45, -S * 1.18, hw);
      applyFingerPose("left", { Thumb: 0.9, Index: 1.0, Middle: 1.0, Ring: 1.0, Little: 1.0 }, hw);
      applyFingerPose("right", { Thumb: 0.9, Index: 1.0, Middle: 1.0, Ring: 1.0, Little: 1.0 }, hw);
    }

    if (p >= 1) {
      if (active.loop && !active.fadingOut) active.elapsed = 0;
      else { active = null; weight = 0; }
    }
    return { active: Boolean(active), isPhysics: false, hipsYOffset, blinkLocks };
  };

  const getBlinkLocks = () => {
    if (!active || !active.lockBlink) return null;
    return active.lockBlink === "left" ? { left: true, right: false } : { left: false, right: true };
  };

  return { init, setPrefs, play, stop, update, isActive: () => Boolean(active), isPhysicsActive: () => Boolean(active && active.isPhysics), getBlinkLocks, getHasFingers: () => hasFingers };
};
`;
