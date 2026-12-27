/**
 * Inline WebView JS module: Confident Grounded Idle Motion Engine.
 * Uses multi-harmonic irrational-ratio drift (never mechanical repeating sine loops),
 * confident upright stance (from avatarConfig.stance), subtle eye saccades,
 * and natural double-blinks (supporting blinkLeft/blinkRight when probed).
 */
export const IDLE_MOTION_ENGINE_JS = `
const createIdleMotionEngine = ({ THREE, getBone, cfg }) => {
    const stance = (cfg && cfg.stance) || {
      upperArmZ: 1.28, upperArmX: 0.08, shoulderZ: 0.025, chinLift: -0.025, lowerArmY: 0.16, lowerArmZ: 0.10,
    };
  let bones = {};
  let armDirSign = -1;
  let baseVrmY = 0;
  let baseHipsX = 0;
  let baseHipsY = 0;

  // Blink scheduler (2.8–5.2s with occasional double-blink)
  let blinkTimer = 2.2 + Math.random() * 2.4;
  let blinkPhase = 0;
  let pendingDoubleBlink = false;

  // Head & eye saccade targets
  let saccadeTimer = 1.6 + Math.random() * 2.4;
  let targetHeadYaw = 0;
  let targetHeadPitch = stance.chinLift;
  let currentHeadYaw = 0;
  let currentHeadPitch = stance.chinLift;

  // Asymmetric weight-shift variety (7–14s)
  let varietyTimer = 7.0 + Math.random() * 7.0;
  let weightBiasTarget = 0;
  let weightBiasCurrent = 0;
  let postureResetPulse = 0;

  const init = (vrm) => {
    bones = {
      hips: getBone(vrm, "hips"),
      spine: getBone(vrm, "spine"),
      chest: getBone(vrm, "chest"),
      upperChest: getBone(vrm, "upperChest"),
      neck: getBone(vrm, "neck"),
      head: getBone(vrm, "head"),
      leftEye: getBone(vrm, "leftEye"),
      rightEye: getBone(vrm, "rightEye"),
      leftShoulder: getBone(vrm, "leftShoulder"),
      rightShoulder: getBone(vrm, "rightShoulder"),
      leftUpperArm: getBone(vrm, "leftUpperArm"),
      rightUpperArm: getBone(vrm, "rightUpperArm"),
      leftLowerArm: getBone(vrm, "leftLowerArm"),
      rightLowerArm: getBone(vrm, "rightLowerArm"),
      leftHand: getBone(vrm, "leftHand"),
      rightHand: getBone(vrm, "rightHand"),
    };
    baseVrmY = vrm.scene.position.y;
    baseHipsX = bones.hips ? bones.hips.position.x : 0;
    baseHipsY = bones.hips ? bones.hips.position.y : 0;

    // Confident relaxed standing pose verified against world-Y arm direction
    const upperAngle = stance.upperArmZ;
    if (bones.leftUpperArm && bones.rightUpperArm) {
      bones.leftUpperArm.rotation.set(0.03, 0, armDirSign * upperAngle);
      bones.rightUpperArm.rotation.set(0.03, 0, -armDirSign * upperAngle);
      vrm.scene.updateMatrixWorld(true);

      const refL = bones.leftLowerArm || bones.leftHand;
      if (refL) {
        const uPos = new THREE.Vector3();
        const lPos = new THREE.Vector3();
        bones.leftUpperArm.getWorldPosition(uPos);
        refL.getWorldPosition(lPos);
        if (lPos.y > uPos.y) {
          armDirSign = -armDirSign;
          bones.leftUpperArm.rotation.set(0.03, 0, armDirSign * upperAngle);
          bones.rightUpperArm.rotation.set(0.03, 0, -armDirSign * upperAngle);
        }
      }
    }

    if (bones.leftShoulder) bones.leftShoulder.rotation.z = armDirSign * stance.shoulderZ;
    if (bones.rightShoulder) bones.rightShoulder.rotation.z = -armDirSign * stance.shoulderZ;
    if (bones.leftLowerArm) bones.leftLowerArm.rotation.set(0, -stance.lowerArmY, armDirSign * stance.lowerArmZ);
    if (bones.rightLowerArm) bones.rightLowerArm.rotation.set(0, stance.lowerArmY, -armDirSign * stance.lowerArmZ);
    if (bones.leftHand) bones.leftHand.rotation.set(0, 0, armDirSign * 0.06);
    if (bones.rightHand) bones.rightHand.rotation.set(0, 0, -armDirSign * 0.06);

    vrm.scene.updateMatrixWorld(true);
    return { bones, armDirSign };
  };

  // Multi-harmonic non-repeating drift (irrational ratios eliminate robotic periodicity)
  const drift = (t, f1, f2, f3) =>
    Math.sin(t * f1) * 0.52 + Math.sin(t * f2 + 1.7) * 0.31 + Math.sin(t * f3 + 3.9) * 0.17;

  const update = ({ vrm, dt, t, mode, exprTarget, hasBlinkLR, blinkLocks }) => {
    const isCalm = mode === "thinking" || mode === "vision_looking";
    const speed = isCalm ? 0.72 : mode === "urgent" ? 1.25 : 1.0;

    // 1. Organic breathing (chest expands, shoulders settle softly — feet stay planted on stage!)
    const breath = drift(t * speed, 1.38, 0.71, 2.09);
    if (bones.chest) bones.chest.rotation.x = breath * 0.038;
    else if (bones.spine) bones.spine.rotation.x = breath * 0.032;
    if (bones.upperChest) bones.upperChest.rotation.x = breath * 0.026;
    if (bones.leftShoulder) bones.leftShoulder.rotation.z = armDirSign * (stance.shoulderZ - breath * 0.024);
    if (bones.rightShoulder) bones.rightShoulder.rotation.z = -armDirSign * (stance.shoulderZ - breath * 0.024);

    // Keep feet solidly grounded (no floating whole-scene sine bob!)
    vrm.scene.position.y = baseVrmY;

    // 2. Asymmetric weight transfer across hips
    varietyTimer -= dt;
    if (varietyTimer <= 0) {
      varietyTimer = 7.0 + Math.random() * 7.0;
      const roll = Math.random();
      if (roll < 0.48) {
        weightBiasTarget = (Math.random() - 0.5) * 0.028;
      } else if (roll < 0.8) {
        targetHeadYaw = (Math.random() - 0.5) * 0.18;
        targetHeadPitch = stance.chinLift + (Math.random() - 0.5) * 0.05;
      } else {
        postureResetPulse = 1.0;
        weightBiasTarget = 0;
      }
    }
    weightBiasCurrent += (weightBiasTarget - weightBiasCurrent) * Math.min(1, dt * 1.2);
    postureResetPulse = Math.max(0, postureResetPulse - dt * 0.85);

    const sway = drift(t * speed, 0.47, 0.23, 0.89);
    const hipsOffsetX = sway * 0.018 + weightBiasCurrent;
    if (bones.hips) {
      bones.hips.position.x = baseHipsX + hipsOffsetX;
      bones.hips.position.y = baseHipsY;
      bones.hips.rotation.x = 0;
      bones.hips.rotation.z = sway * 0.024 + weightBiasCurrent * 0.65;
      bones.hips.rotation.y = drift(t * speed, 0.31, 0.17, 0.61) * 0.038;
    }

    // 3. Natural eye/head micro-saccades around confident chin-lifted gaze
    saccadeTimer -= dt;
    if (saccadeTimer <= 0) {
      const yawRange = mode === "thinking" ? 0.16 : 0.10;
      targetHeadYaw = (Math.random() - 0.5) * yawRange;
      targetHeadPitch = stance.chinLift + (Math.random() - 0.5) * 0.04;
      saccadeTimer = 1.8 + Math.random() * 2.8;
    }
    currentHeadYaw += (targetHeadYaw - currentHeadYaw) * Math.min(1, dt * 2.2);
    currentHeadPitch += (targetHeadPitch - currentHeadPitch) * Math.min(1, dt * 2.2);

    // Subtle eye tracking when eye bones exist
    if (bones.leftEye && bones.rightEye) {
      const gazeY = mode === "thinking" ? 0.08 : mode === "vision_looking" ? -0.05 : 0;
      const gazeX = mode === "thinking" ? -0.10 : currentHeadYaw * 0.45;
      bones.leftEye.rotation.set(gazeY, gazeX, 0);
      bones.rightEye.rotation.set(gazeY, gazeX, 0);
    }

    // 4. Natural blinking (prefers blinkLeft/blinkRight when probed)
    blinkTimer -= dt;
    if (blinkTimer <= 0 && blinkPhase === 0) {
      blinkPhase = 0.16;
      if (!pendingDoubleBlink && Math.random() < 0.22) {
        pendingDoubleBlink = true;
        blinkTimer = 0.28;
      } else {
        pendingDoubleBlink = false;
        blinkTimer = 2.8 + Math.random() * 2.4;
      }
    }
    let blinkVal = 0;
    if (blinkPhase > 0) {
      blinkPhase = Math.max(0, blinkPhase - dt);
      const half = 0.08;
      blinkVal = blinkPhase > half ? 1 - (blinkPhase - half) / half : blinkPhase / half;
    }
    if (hasBlinkLR) {
      if (!(blinkLocks && blinkLocks.left)) exprTarget.blinkLeft = blinkVal;
      if (!(blinkLocks && blinkLocks.right)) exprTarget.blinkRight = blinkVal;
      exprTarget.blink = 0;
    } else if (!(blinkLocks && (blinkLocks.left || blinkLocks.right))) {
      exprTarget.blink = blinkVal;
    }

    if (mode === "idle" || mode === "listening") {
      exprTarget.fun = Math.max(exprTarget.fun || 0, (cfg && cfg.eyeSafeEmotionCap && cfg.eyeSafeEmotionCap.idleWarmth) || 0.06);
    }

    return {
      breath,
      sway,
      hipsOffsetX,
      postureReset: Math.sin(postureResetPulse * Math.PI),
      headYawOffset: currentHeadYaw,
      headPitchOffset: currentHeadPitch,
      bones,
      armDirSign,
      stance,
    };
  };

  return { init, update };
};
`;
