/**
 * Inline WebView JS module: Idle Motion Engine.
 * Handles relaxed standing pose (world-Y arm direction check), breathing across
 * chest/upperChest/shoulders, hips weight shift, natural double-blinks, and subtle head sway.
 */
export const IDLE_MOTION_ENGINE_JS = `
const createIdleMotionEngine = ({ THREE, getBone }) => {
  let bones = {};
  let armDirSign = -1;
  let baseVrmY = 0;
  let baseHipsX = 0;

  // Blink scheduler (3–5s with occasional double-blink)
  let blinkTimer = 2.4 + Math.random() * 2.2;
  let blinkPhase = 0;
  let pendingDoubleBlink = false;

  // Subtle gaze/head saccade timer
  let saccadeTimer = 1.8 + Math.random() * 2.5;
  let targetHeadYaw = 0;
  let targetHeadPitch = 0;
  let currentHeadYaw = 0;
  let currentHeadPitch = 0;

  // Idle variety scheduler (every 8–15s: subtle weight shift, gaze shift, or posture reset)
  let varietyTimer = 8.0 + Math.random() * 7.0;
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

    // Lower arms neatly from T-pose and verify world-Y direction mathematically
    const upperAngle = 1.24;
    if (bones.leftUpperArm && bones.rightUpperArm) {
      bones.leftUpperArm.rotation.set(0.05, 0, armDirSign * upperAngle);
      bones.rightUpperArm.rotation.set(0.05, 0, -armDirSign * upperAngle);
      vrm.scene.updateMatrixWorld(true);

      const refL = bones.leftLowerArm || bones.leftHand;
      if (refL) {
        const uPos = new THREE.Vector3();
        const lPos = new THREE.Vector3();
        bones.leftUpperArm.getWorldPosition(uPos);
        refL.getWorldPosition(lPos);
        if (lPos.y > uPos.y) {
          armDirSign = -armDirSign;
          bones.leftUpperArm.rotation.set(0.05, 0, armDirSign * upperAngle);
          bones.rightUpperArm.rotation.set(0.05, 0, -armDirSign * upperAngle);
        }
      }
    }

    if (bones.leftShoulder) bones.leftShoulder.rotation.z = armDirSign * 0.05;
    if (bones.rightShoulder) bones.rightShoulder.rotation.z = -armDirSign * 0.05;
    if (bones.leftLowerArm) bones.leftLowerArm.rotation.set(0, -0.22, armDirSign * 0.16);
    if (bones.rightLowerArm) bones.rightLowerArm.rotation.set(0, 0.22, -armDirSign * 0.16);
    if (bones.leftHand) bones.leftHand.rotation.set(0, 0, armDirSign * 0.08);
    if (bones.rightHand) bones.rightHand.rotation.set(0, 0, -armDirSign * 0.08);

    vrm.scene.updateMatrixWorld(true);
    return { bones, armDirSign };
  };

  const update = ({ vrm, dt, t, mode, exprTarget }) => {
    const isCalm = mode === "thinking";
    const speed = isCalm ? 0.72 : 1.0;

    // 1. Noticeable breathing across chest, upperChest, and shoulders (readable in full-body view)
    const breath = Math.sin(t * 1.7 * speed);
    vrm.scene.position.y = baseVrmY + breath * 0.011;
    if (bones.chest) bones.chest.rotation.x = breath * 0.044;
    else if (bones.spine) bones.spine.rotation.x = breath * 0.038;
    if (bones.upperChest) bones.upperChest.rotation.x = breath * 0.032;
    if (bones.leftShoulder) bones.leftShoulder.rotation.z = armDirSign * (0.05 - breath * 0.034);
    if (bones.rightShoulder) bones.rightShoulder.rotation.z = -armDirSign * (0.05 - breath * 0.034);

    // 2. Clear gentle hips weight shift + randomized idle variety (every 8–15s)
    varietyTimer -= dt;
    if (varietyTimer <= 0) {
      varietyTimer = 8.0 + Math.random() * 7.0;
      const roll = Math.random();
      if (roll < 0.45) {
        weightBiasTarget = (Math.random() - 0.5) * 0.036;
      } else if (roll < 0.78) {
        targetHeadYaw = (Math.random() - 0.5) * 0.22;
        targetHeadPitch = (Math.random() - 0.5) * 0.08;
      } else {
        postureResetPulse = 1.0;
        weightBiasTarget = 0;
      }
    }
    weightBiasCurrent += (weightBiasTarget - weightBiasCurrent) * Math.min(1, dt * 1.4);
    postureResetPulse = Math.max(0, postureResetPulse - dt * 0.9);

    const sway = Math.sin(t * 0.65 * speed);
    if (bones.hips) {
      bones.hips.position.x = baseHipsX + sway * 0.024 + weightBiasCurrent;
      bones.hips.rotation.z = sway * 0.036 + weightBiasCurrent * 0.85;
      bones.hips.rotation.y = Math.sin(t * 0.4 * speed) * 0.045;
    }

    // 3. Subtle head saccades & micro-motion
    saccadeTimer -= dt;
    if (saccadeTimer <= 0) {
      targetHeadYaw = (Math.random() - 0.5) * 0.12;
      targetHeadPitch = (Math.random() - 0.5) * 0.05;
      saccadeTimer = 1.9 + Math.random() * 2.8;
    }
    currentHeadYaw += (targetHeadYaw - currentHeadYaw) * Math.min(1, dt * 2.2);
    currentHeadPitch += (targetHeadPitch - currentHeadPitch) * Math.min(1, dt * 2.2);

    // 4. Natural auto-blinking (3–5s, occasional double-blink)
    blinkTimer -= dt;
    if (blinkTimer <= 0 && blinkPhase === 0) {
      blinkPhase = 0.16;
      if (!pendingDoubleBlink && Math.random() < 0.24) {
        pendingDoubleBlink = true;
        blinkTimer = 0.28;
      } else {
        pendingDoubleBlink = false;
        blinkTimer = 3.0 + Math.random() * 2.0;
      }
    }
    if (blinkPhase > 0) {
      blinkPhase = Math.max(0, blinkPhase - dt);
      const half = 0.08;
      exprTarget.blink = blinkPhase > half ? 1 - (blinkPhase - half) / half : blinkPhase / half;
    } else {
      exprTarget.blink = 0;
    }

    // 5. Very light idle warmth (<= 0.06 so eyes stay wide open and bright)
    if (mode === "idle" || mode === "listening") {
      exprTarget.fun = Math.max(exprTarget.fun || 0, 0.05);
    }

    return {
      breath,
      sway,
      postureReset: Math.sin(postureResetPulse * Math.PI),
      headYawOffset: currentHeadYaw,
      headPitchOffset: currentHeadPitch,
      bones,
      armDirSign,
    };
  };

  return { init, update };
};
`;
