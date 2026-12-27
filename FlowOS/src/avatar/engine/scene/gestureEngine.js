/**
 * Inline WebView JS module: Dynamic Situation-Driven Gesture & Body Language Solver.
 * Replaces rigid repeating speaking sine loops with:
 * - State postures (idle, listening, thinking, speaking, action_running, success, error, vision_looking, urgent)
 * - Real PCM energy-peak speech accents (explain, beat, nod, tilt) with randomized cooldowns
 * - Smooth velocity-matched blending and instant settle on urgent/barge-in.
 */
export const GESTURE_ENGINE_JS = `
const createGestureEngine = ({ cfg } = {}) => {
  const gCfg = (cfg && cfg.gesture) || { baseEnergy: 1.0, accentCooldownSec: 1.25, minPeakDelta: 0.18 };
  let activeGesture = null; // { name, timer, duration, intensity }
  let energyBoost = gCfg.baseEnergy;
  let accentCooldown = 0;
  let lastAccent = "";
  let speechPulse = 0;

  const pose = {
    spineX: 0, chestX: 0, hipsYOffset: 0,
    headX: 0, headY: 0, headZ: 0,
    lShoulderZ: 0, rShoulderZ: 0,
    lUpperZ: 0, lUpperX: 0, rUpperZ: 0, rUpperX: 0,
    lLowerY: 0, rLowerY: 0, lLowerZ: 0, rLowerZ: 0,
  };

  const lerp = (cur, target, rate) => cur + (target - cur) * rate;
  const drift = (t, f1, f2) => Math.sin(t * f1) * 0.62 + Math.sin(t * f2 + 2.1) * 0.38;

  const setEnergy = (val) => {
    const num = Number(val);
    energyBoost = Number.isFinite(num) ? Math.max(0.8, Math.min(1.32, num)) : 1.0;
  };

  const trigger = (name, intensity = 1.0) => {
    const key = String(name || "").toLowerCase();
    const durations = {
      wave: 2.2, nod: 1.2, explain: 1.9, beat: 0.85, tilt: 1.5,
      shake: 1.15, raise_hand: 2.3, jump: 1.1, laugh: 1.9, shrug: 1.6, bow: 1.9,
    };
    if (key === "boost") {
      energyBoost = Math.min(1.3, energyBoost + 0.18);
      return;
    }
    if (!durations[key]) return;
    activeGesture = { name: key, timer: 0, duration: durations[key], intensity: Math.max(0.5, Math.min(1.3, intensity)) };
  };

  // Triggered dynamically from real decoded PCM energy peaks during speech
  const onEnergyPeak = (level) => {
    speechPulse = Math.max(speechPulse, Math.min(1, Number(level) || 0.5));
    if (accentCooldown > 0 || activeGesture) return;
    const choices = ["explain", "beat", "nod"].filter((c) => c !== lastAccent);
    const pick = choices[Math.floor(Math.random() * choices.length)] || "beat";
    lastAccent = pick;
    accentCooldown = gCfg.accentCooldownSec + Math.random() * 1.1;
    trigger(pick, 0.72 + Math.min(0.45, level * 0.5));
  };

  const update = ({ dt, t, mode, idle, isSpeaking, exprTarget }) => {
    const { bones, armDirSign, sway, headYawOffset, headPitchOffset, postureReset, stance } = idle;
    if (!bones) return { hipsYOffset: 0 };

    energyBoost = lerp(energyBoost, 1.0, Math.min(1, dt * 0.55));
    speechPulse = lerp(speechPulse, 0, Math.min(1, dt * 4.5));
    accentCooldown = Math.max(0, accentCooldown - dt);

    const baseUpperZ = (stance && stance.upperArmZ) || 1.12;
    const baseShoulderZ = (stance && stance.shoulderZ) || 0.03;
    const baseLowerY = (stance && stance.lowerArmY) || 0.24;
    const baseLowerZ = (stance && stance.lowerArmZ) || 0.14;

    // Confident neutral resting targets with non-repeating micro-drift
    let tSpineX = -0.015;
    let tChestX = 0;
    let tHipsY = 0;
    let tHeadX = headPitchOffset + drift(t, 0.83, 1.49) * 0.018;
    let tHeadY = headYawOffset + drift(t, 0.41, 0.79) * 0.028;
    let tHeadZ = drift(t, 0.53, 1.07) * 0.03 - sway * 0.028;

    let tLShoulderZ = armDirSign * baseShoulderZ;
    let tRShoulderZ = -armDirSign * baseShoulderZ;
    const armBreath = drift(t, 0.91, 1.63) * 0.026 + (postureReset || 0) * 0.045;
    let tLUpperZ = armDirSign * (baseUpperZ + armBreath);
    let tRUpperZ = -armDirSign * (baseUpperZ - armBreath);
    let tLUpperX = 0.03;
    let tRUpperX = 0.03;
    let tLLowerY = -baseLowerY;
    let tRLowerY = baseLowerY;
    let tLLowerZ = armDirSign * baseLowerZ;
    let tRLowerZ = -armDirSign * baseLowerZ;

    // Intent/state posture layers
    if (mode === "speaking" || isSpeaking) {
      const e = energyBoost + speechPulse * 0.25;
      tSpineX = 0.035;
      tHeadX += speechPulse * 0.045 + drift(t, 1.9, 3.1) * 0.018;
      tHeadY += drift(t, 0.95, 1.71) * 0.042;
      tHeadZ += drift(t, 1.13, 1.97) * 0.034;
      // Engaged open posture without repeating robotic arm loop
      tLUpperZ = armDirSign * (baseUpperZ - 0.14 - speechPulse * 0.06 * e);
      tRUpperZ = -armDirSign * (baseUpperZ - 0.14 - speechPulse * 0.06 * e);
      tLUpperX = -0.18 - speechPulse * 0.08 * e;
      tRUpperX = -0.18 - speechPulse * 0.08 * e;
      tLLowerY = -0.52 - speechPulse * 0.18 * e;
      tRLowerY = 0.52 + speechPulse * 0.18 * e;
      tLLowerZ = armDirSign * (0.28 + speechPulse * 0.06);
      tRLowerZ = -armDirSign * (0.28 + speechPulse * 0.06);
    } else if (mode === "listening") {
      tSpineX = 0.048;
      tHeadX += 0.02 + drift(t, 0.67, 1.29) * 0.02;
      tHeadZ += 0.028;
      tLShoulderZ = armDirSign * (baseShoulderZ - 0.015);
      tRShoulderZ = -armDirSign * (baseShoulderZ - 0.015);
    } else if (mode === "thinking") {
      tHeadZ += 0.10;
      tHeadY -= 0.07;
      tHeadX -= 0.04;
      tRUpperZ = -armDirSign * 0.72;
      tRUpperX = -0.44;
      tRLowerY = 0.88;
      tRLowerZ = -armDirSign * 0.24;
    } else if (mode === "vision_looking") {
      tSpineX = 0.055;
      tHeadX += 0.055;
      tHeadZ -= 0.03;
      exprTarget.surprised = Math.max(exprTarget.surprised || 0, 0.10);
    } else if (mode === "action_running") {
      tSpineX = 0.03;
      tHeadX += 0.03;
      tLUpperZ = armDirSign * (baseUpperZ - 0.10);
      tRUpperZ = -armDirSign * (baseUpperZ - 0.10);
      tLLowerY = -0.42;
      tRLowerY = 0.42;
    } else if (mode === "success") {
      tSpineX = -0.025;
      tHeadX -= 0.03;
      exprTarget.happy = Math.max(exprTarget.happy || 0, 0.12);
    } else if (mode === "error") {
      tSpineX = 0.02;
      tHeadX += 0.04;
      exprTarget.sorrow = Math.max(exprTarget.sorrow || 0, 0.18);
    } else if (mode === "urgent") {
      tSpineX = 0.06;
      tHeadX = 0;
      tHeadZ = 0;
    }

    // Dynamic weighted one-shot gestures
    if (activeGesture) {
      activeGesture.timer += dt;
      const p = Math.min(1, activeGesture.timer / activeGesture.duration);
      const env = Math.sin(p * Math.PI);
      const holdEnv = p < 0.22 ? p / 0.22 : p > 0.78 ? (1 - p) / 0.22 : 1;
      const k = activeGesture.intensity;

      if (activeGesture.name === "wave") {
        tRUpperZ = -armDirSign * (0.28 * holdEnv + baseUpperZ * (1 - holdEnv));
        tRUpperX = -0.16 * holdEnv;
        tRLowerY = 0.48 * holdEnv;
        tRLowerZ = -armDirSign * (0.34 + Math.sin(t * 9.8) * 0.30) * holdEnv;
        tHeadZ -= 0.065 * holdEnv;
        exprTarget.joy = Math.max(exprTarget.joy || 0, 0.13 * holdEnv);
      } else if (activeGesture.name === "explain") {
        tLUpperZ = armDirSign * (baseUpperZ - 0.30 * env * k);
        tRUpperZ = -armDirSign * (baseUpperZ - 0.28 * env * k);
        tLUpperX = -0.28 * env * k;
        tRUpperX = -0.24 * env * k;
        tLLowerY = -0.78 * env * k;
        tRLowerY = 0.76 * env * k;
        tLLowerZ = armDirSign * 0.38 * env;
        tRLowerZ = -armDirSign * 0.38 * env;
      } else if (activeGesture.name === "beat") {
        const tap = Math.sin(p * Math.PI * 2) * 0.5 + 0.5;
        tRUpperX -= 0.18 * tap * env * k;
        tRLowerY += 0.28 * tap * env * k;
        tHeadX += 0.04 * tap * env * k;
      } else if (activeGesture.name === "nod") {
        tHeadX += Math.sin(p * Math.PI * 3.5) * 0.11 * env * k;
        tRUpperZ = -armDirSign * (baseUpperZ - 0.18 * env);
        tRLowerY = 0.58 * env;
      } else if (activeGesture.name === "shake") {
        tHeadY += Math.sin(p * Math.PI * 4) * 0.12 * env;
        exprTarget.sorrow = Math.max(exprTarget.sorrow || 0, 0.18 * env);
      } else if (activeGesture.name === "tilt") {
        tHeadZ += 0.14 * env * k;
        exprTarget.surprised = Math.max(exprTarget.surprised || 0, 0.16 * env);
      } else if (activeGesture.name === "raise_hand") {
        tRUpperZ = -armDirSign * (-0.30 * holdEnv + baseUpperZ * (1 - holdEnv));
        tRUpperX = -0.18 * holdEnv;
        tRLowerZ = -armDirSign * 0.12 * holdEnv;
        exprTarget.joy = Math.max(exprTarget.joy || 0, 0.13 * holdEnv);
      } else if (activeGesture.name === "jump") {
        tHipsY = p < 0.22
          ? -0.07 * Math.sin((p / 0.22) * Math.PI)
          : p < 0.72
            ? 0.20 * Math.sin(((p - 0.22) / 0.50) * Math.PI)
            : -0.03 * Math.sin(((p - 0.72) / 0.28) * Math.PI);
        const lift = p >= 0.2 && p <= 0.78 ? Math.sin(((p - 0.2) / 0.58) * Math.PI) : 0;
        tLUpperZ = armDirSign * (0.42 * lift + baseUpperZ * (1 - lift));
        tRUpperZ = -armDirSign * (0.42 * lift + baseUpperZ * (1 - lift));
        exprTarget.joy = Math.max(exprTarget.joy || 0, 0.13 * env);
      } else if (activeGesture.name === "laugh") {
        const chuckle = Math.sin(t * 13.5);
        tChestX = chuckle * 0.055 * env;
        tHeadX = -0.11 * env + chuckle * 0.035 * env;
        exprTarget.fun = Math.max(exprTarget.fun || 0, 0.14 * env);
      } else if (activeGesture.name === "shrug") {
        tLShoulderZ = armDirSign * (-0.20 * holdEnv + baseShoulderZ * (1 - holdEnv));
        tRShoulderZ = -armDirSign * (-0.20 * holdEnv + baseShoulderZ * (1 - holdEnv));
        tLLowerY = -0.74 * holdEnv;
        tRLowerY = 0.74 * holdEnv;
        tHeadZ += 0.10 * holdEnv;
      } else if (activeGesture.name === "bow") {
        tSpineX = 0.30 * holdEnv;
        tHeadX = 0.14 * holdEnv;
      }

      if (activeGesture.timer >= activeGesture.duration) activeGesture = null;
    }

    const r = Math.min(1, dt * (mode === "urgent" ? 14.0 : 8.0));
    pose.spineX = lerp(pose.spineX, tSpineX, r);
    pose.chestX = lerp(pose.chestX, tChestX, r);
    pose.hipsYOffset = lerp(pose.hipsYOffset, tHipsY, Math.min(1, dt * 11.0));
    pose.headX = lerp(pose.headX, tHeadX, r);
    pose.headY = lerp(pose.headY, tHeadY, r);
    pose.headZ = lerp(pose.headZ, tHeadZ, r);
    pose.lShoulderZ = lerp(pose.lShoulderZ, tLShoulderZ, r);
    pose.rShoulderZ = lerp(pose.rShoulderZ, tRShoulderZ, r);
    pose.lUpperZ = lerp(pose.lUpperZ, tLUpperZ, r);
    pose.rUpperZ = lerp(pose.rUpperZ, tRUpperZ, r);
    pose.lUpperX = lerp(pose.lUpperX, tLUpperX, r);
    pose.rUpperX = lerp(pose.rUpperX, tRUpperX, r);
    pose.lLowerY = lerp(pose.lLowerY, tLLowerY, r);
    pose.rLowerY = lerp(pose.rLowerY, tRLowerY, r);
    pose.lLowerZ = lerp(pose.lLowerZ, tLLowerZ, r);
    pose.rLowerZ = lerp(pose.rLowerZ, tRLowerZ, r);

    if (bones.spine) bones.spine.rotation.x = pose.spineX;
    if (bones.chest && Math.abs(pose.chestX) > 0.001) bones.chest.rotation.x += pose.chestX;
    if (bones.hips) bones.hips.position.y += pose.hipsYOffset;
    if (bones.head) {
      bones.head.rotation.x = pose.headX;
      bones.head.rotation.y = pose.headY;
      bones.head.rotation.z = pose.headZ;
    }
    if (bones.leftShoulder) bones.leftShoulder.rotation.z = pose.lShoulderZ;
    if (bones.rightShoulder) bones.rightShoulder.rotation.z = pose.rShoulderZ;
    if (bones.leftUpperArm) {
      bones.leftUpperArm.rotation.z = pose.lUpperZ;
      bones.leftUpperArm.rotation.x = pose.lUpperX;
    }
    if (bones.rightUpperArm) {
      bones.rightUpperArm.rotation.z = pose.rUpperZ;
      bones.rightUpperArm.rotation.x = pose.rUpperX;
    }
    if (bones.leftLowerArm) {
      bones.leftLowerArm.rotation.y = pose.lLowerY;
      bones.leftLowerArm.rotation.z = pose.lLowerZ;
    }
    if (bones.rightLowerArm) {
      bones.rightLowerArm.rotation.y = pose.rLowerY;
      bones.rightLowerArm.rotation.z = pose.rLowerZ;
    }

    return { hipsYOffset: pose.hipsYOffset };
  };

  return { setEnergy, trigger, onEnergyPeak, update };
};
`;
