/**
 * Inline WebView JS module: Gesture & Body Language Engine.
 * Smoothly layers greeting wave, action confirmation nod, open-palm explain,
 * thinking chin tilt, attentive listening lean, and dynamic one-shot emotes
 * (raise_hand, jump, laugh, wave, nod, shrug, bow).
 */
export const GESTURE_ENGINE_JS = `
const createGestureEngine = () => {
  let activeGesture = null; // { name, timer, duration }
  let energyBoost = 1.0;

  const pose = {
    spineX: 0, chestX: 0, hipsYOffset: 0,
    headX: 0, headY: 0, headZ: 0,
    lShoulderZ: 0, rShoulderZ: 0,
    lUpperZ: 0, lUpperX: 0, rUpperZ: 0, rUpperX: 0,
    lLowerY: 0, rLowerY: 0, lLowerZ: 0, rLowerZ: 0,
  };

  const lerp = (cur, target, rate) => cur + (target - cur) * rate;

  const setEnergy = (val) => {
    const num = Number(val);
    energyBoost = Number.isFinite(num) ? Math.max(0.8, Math.min(1.35, num)) : 1.0;
  };

  const trigger = (name) => {
    const key = String(name || "").toLowerCase();
    const durations = {
      wave: 2.3, nod: 1.4, explain: 2.8, tilt: 1.8,
      raise_hand: 2.4, jump: 1.15, laugh: 2.0, shrug: 1.8, bow: 2.0,
    };
    if (key === "boost") {
      energyBoost = 1.22;
      return;
    }
    if (!durations[key]) return;
    activeGesture = { name: key, timer: 0, duration: durations[key] };
  };

  const update = ({ dt, t, mode, idle, isSpeaking, exprTarget }) => {
    const { bones, armDirSign, sway, headYawOffset, headPitchOffset, postureReset } = idle;
    if (!bones) return;

    energyBoost = lerp(energyBoost, 1.0, Math.min(1, dt * 0.6));

    // Base relaxed targets
    let tSpineX = 0;
    let tChestX = 0;
    let tHipsY = 0;
    let tHeadX = headPitchOffset + Math.sin(t * 1.0) * 0.025;
    let tHeadY = headYawOffset + Math.sin(t * 0.5) * 0.04;
    let tHeadZ = Math.sin(t * 0.72) * 0.042 - sway * 0.038;

    let tLShoulderZ = armDirSign * 0.05;
    let tRShoulderZ = -armDirSign * 0.05;
    const armSway = Math.sin(t * 1.15) * 0.042 + (postureReset || 0) * 0.06;
    let tLUpperZ = armDirSign * (1.24 + armSway);
    let tRUpperZ = -armDirSign * (1.24 - armSway);
    let tLUpperX = 0.05;
    let tRUpperX = 0.05;
    let tLLowerY = -0.22;
    let tRLowerY = 0.22;
    let tLLowerZ = armDirSign * 0.16;
    let tRLowerZ = -armDirSign * 0.16;

    // Mode-driven body language layers
    if (mode === "speaking" || isSpeaking) {
      const e = energyBoost;
      const emphasis = Math.sin(t * 2.6) * e;
      const alt = Math.sin(t * 1.85);
      const sweep = Math.cos(t * 1.4) * e;
      tSpineX = 0.048;
      tHeadX += Math.sin(t * 4.2) * 0.05 * e;
      tHeadY += sweep * 0.055;
      tHeadZ += Math.sin(t * 1.55) * 0.048;

      tLUpperZ = armDirSign * (0.86 - Math.max(0, alt) * 0.22 * e);
      tRUpperZ = -armDirSign * (0.86 - Math.max(0, -alt) * 0.22 * e);
      tLUpperX = -0.34 - Math.max(0, alt) * 0.24 * e;
      tRUpperX = -0.34 - Math.max(0, -alt) * 0.24 * e;
      tLLowerY = -0.82 - emphasis * 0.26;
      tRLowerY = 0.82 - emphasis * 0.26;
      tLLowerZ = armDirSign * (0.42 + sweep * 0.14);
      tRLowerZ = -armDirSign * (0.42 - sweep * 0.14);
    } else if (mode === "listening") {
      tSpineX = 0.05;
      tHeadX += Math.max(0, Math.sin(t * 0.9)) * 0.045;
      tHeadZ += 0.032;
    } else if (mode === "thinking") {
      tHeadZ += 0.12;
      tHeadY -= 0.08;
      tHeadX -= 0.035;
      tRUpperZ = -armDirSign * 0.72;
      tRUpperX = -0.45;
      tRLowerY = 0.92;
      tRLowerZ = -armDirSign * 0.25;
    }

    // One-shot dynamic emotes (smooth ease-in → hold → ease-out)
    if (activeGesture) {
      activeGesture.timer += dt;
      const p = Math.min(1, activeGesture.timer / activeGesture.duration);
      const env = Math.sin(p * Math.PI);
      const holdEnv = p < 0.2 ? p / 0.2 : p > 0.8 ? (1 - p) / 0.2 : 1;

      if (activeGesture.name === "wave") {
        tRUpperZ = -armDirSign * (0.28 * holdEnv + 1.24 * (1 - holdEnv));
        tRUpperX = -0.15 * holdEnv;
        tRLowerY = 0.48 * holdEnv;
        tRLowerZ = -armDirSign * (0.35 + Math.sin(t * 10.5) * 0.34) * holdEnv;
        tHeadZ -= 0.07 * holdEnv;
        exprTarget.joy = Math.max(exprTarget.joy || 0, 0.14 * holdEnv);
      } else if (activeGesture.name === "raise_hand") {
        tRUpperZ = -armDirSign * (-0.32 * holdEnv + 1.24 * (1 - holdEnv));
        tRUpperX = -0.18 * holdEnv;
        tRLowerZ = -armDirSign * 0.12 * holdEnv;
        tRLowerY = 0.15 * holdEnv;
        tHeadX -= 0.05 * holdEnv;
        exprTarget.joy = Math.max(exprTarget.joy || 0, 0.14 * holdEnv);
      } else if (activeGesture.name === "jump") {
        // Crouch → upward bounce → landing settle
        const bounce = p < 0.22
          ? -0.09 * Math.sin((p / 0.22) * Math.PI)
          : p < 0.72
            ? 0.22 * Math.sin(((p - 0.22) / 0.50) * Math.PI)
            : -0.04 * Math.sin(((p - 0.72) / 0.28) * Math.PI);
        tHipsY = bounce;
        const armLift = p >= 0.2 && p <= 0.78 ? Math.sin(((p - 0.2) / 0.58) * Math.PI) : 0;
        tLUpperZ = armDirSign * (0.38 * armLift + 1.24 * (1 - armLift));
        tRUpperZ = -armDirSign * (0.38 * armLift + 1.24 * (1 - armLift));
        tSpineX = p < 0.22 ? 0.14 : -0.04 * armLift;
        exprTarget.joy = Math.max(exprTarget.joy || 0, 0.14 * env);
      } else if (activeGesture.name === "laugh") {
        const chuckle = Math.sin(t * 14.0);
        tChestX = chuckle * 0.065 * env;
        tLShoulderZ = armDirSign * (0.05 - Math.abs(chuckle) * 0.12 * env);
        tRShoulderZ = -armDirSign * (0.05 - Math.abs(chuckle) * 0.12 * env);
        tHeadX = -0.14 * env + chuckle * 0.04 * env;
        tLUpperZ = armDirSign * (0.95 * env + 1.24 * (1 - env));
        tRUpperZ = -armDirSign * (0.95 * env + 1.24 * (1 - env));
        exprTarget.fun = Math.max(exprTarget.fun || 0, 0.14 * env);
        exprTarget.joy = Math.max(exprTarget.joy || 0, 0.14 * env);
      } else if (activeGesture.name === "shrug") {
        tLShoulderZ = armDirSign * (-0.22 * holdEnv + 0.05 * (1 - holdEnv));
        tRShoulderZ = -armDirSign * (-0.22 * holdEnv + 0.05 * (1 - holdEnv));
        tLUpperZ = armDirSign * (0.92 * holdEnv + 1.24 * (1 - holdEnv));
        tRUpperZ = -armDirSign * (0.92 * holdEnv + 1.24 * (1 - holdEnv));
        tLLowerY = -0.78 * holdEnv;
        tRLowerY = 0.78 * holdEnv;
        tLLowerZ = armDirSign * 0.45 * holdEnv;
        tRLowerZ = -armDirSign * 0.45 * holdEnv;
        tHeadZ += 0.12 * holdEnv;
      } else if (activeGesture.name === "bow") {
        tSpineX = 0.34 * holdEnv;
        tHeadX = 0.16 * holdEnv;
        tLUpperZ = armDirSign * 1.18;
        tRUpperZ = -armDirSign * 1.18;
      } else if (activeGesture.name === "nod") {
        tHeadX += Math.sin(p * Math.PI * 4) * 0.12 * env;
        tRUpperZ = -armDirSign * (0.88 * env + 1.24 * (1 - env));
        tRUpperX = -0.28 * env;
        tRLowerY = 0.65 * env;
      } else if (activeGesture.name === "tilt") {
        tHeadZ += 0.15 * env;
        exprTarget.surprised = Math.max(exprTarget.surprised || 0, 0.18 * env);
      } else if (activeGesture.name === "explain") {
        tLUpperZ = armDirSign * (0.84 * env + 1.24 * (1 - env));
        tRUpperZ = -armDirSign * (0.84 * env + 1.24 * (1 - env));
        tLLowerY = -0.78 * env;
        tRLowerY = 0.78 * env;
      }

      if (activeGesture.timer >= activeGesture.duration) activeGesture = null;
    }

    const r = Math.min(1, dt * 8.0);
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
  };

  return { setEnergy, trigger, update };
};
`;
