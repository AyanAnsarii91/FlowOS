/**
 * Inline WebView JS module: Calibrated 2-Bone Analytical IK Emote & Stunt Runner.
 * - Uses real world-space Law-of-Cosines 2-bone IK against Megumi's actual bones
 *   (salute -> forehead, flying_kiss -> lips -> +Z, clap -> chest midline,
 *    heart_pose -> upper chest, facepalm -> eyes, think_chin -> chin,
 *    peace -> cheek, wave -> outside shoulder, raise_hand -> above head!).
 * - Zero guessed Euler signs for arms! Also exports pure-JS `solveTwoBoneIk`
 *   for Node forward-kinematics verification tests.
 * - Keeps blinkLocks isolated from auto-blink and mouth channel unlocked while speaking.
 * - Returns cleanly to megumi.vrm's skirt-safe rest pose (upperArmX: -0.06).
 */

export { solveTwoBoneIk } from "./emoteSafety.js";

export const EMOTE_RUNNER_JS = `
const createEmoteRunner = ({ THREE, getBone, cfg, physics, post }) => {
  const safety = typeof createEmoteSafety === "function" ? createEmoteSafety({ THREE, post }) : null;
  const stance = (cfg && cfg.stance) || {
    upperArmZ: 1.18, upperArmX: -0.06, shoulderZ: 0.025, chinLift: -0.025, lowerArmY: 0.18, lowerArmZ: 0.12,
  };
  let bones = {};
  let fingerMap = { left: {}, right: {} };
  let baseHipsPos = { x: 0, y: 0, z: 0 };
  let baseVrmY = 0;
  let hasFingers = false;
  let armDirSign = -1;
  let charScale = { h: 1.55, shoulderW: 0.28, armL1: 0.24, armL2: 0.22, fwdSign: 1 };

  let active = null;
  let prefs = { flirtyLevel: "subtle", idleEnergy: "alive", physicsPreset: "realistic", emoteSpeed: 1.0 };
  let idleCooldown = 30 + Math.random() * 16;
  let weight = 0;

  const qTmp = new THREE.Quaternion();
  const qParent = new THREE.Quaternion();
  const qCurW = new THREE.Quaternion();
  const qDeltaW = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const vD = new THREE.Vector3();
  const vTarget = new THREE.Vector3();
  const vPole = new THREE.Vector3();

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smoothstep = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };
  const easeOutBack = (x) => { const c = clamp(x, 0, 1); const c1 = 1.15; return 1 + (c1 + 1) * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2); };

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
    vrm.scene.updateMatrixWorld(true);
    baseHipsPos = bones.hips
      ? { x: bones.hips.position.x, y: bones.hips.position.y, z: bones.hips.position.z }
      : { x: 0, y: 0, z: 0 };
    baseVrmY = vrm.scene.position.y;

    // Measure live anatomical dimensions for accurate 2-bone IK anchors
    const pLU = new THREE.Vector3(); const pRU = new THREE.Vector3();
    const pLL = new THREE.Vector3(); const pLH = new THREE.Vector3();
    const pHead = new THREE.Vector3(); const pFoot = new THREE.Vector3();
    if (bones.leftUpperArm && bones.rightUpperArm) {
      bones.leftUpperArm.getWorldPosition(pLU);
      bones.rightUpperArm.getWorldPosition(pRU);
      charScale.shoulderW = Math.max(0.20, pLU.distanceTo(pRU));
    }
    if (bones.leftUpperArm && bones.leftLowerArm && bones.leftHand) {
      bones.leftUpperArm.getWorldPosition(pLU);
      bones.leftLowerArm.getWorldPosition(pLL);
      bones.leftHand.getWorldPosition(pLH);
      charScale.armL1 = Math.max(0.16, pLU.distanceTo(pLL));
      charScale.armL2 = Math.max(0.14, pLL.distanceTo(pLH));
    }
    if (bones.head && bones.leftFoot) {
      bones.head.getWorldPosition(pHead);
      bones.leftFoot.getWorldPosition(pFoot);
      charScale.h = Math.max(1.0, pHead.y - pFoot.y + 0.14);
    }
    // Forward direction (+Z after VRMUtils.rotateVRM0 on VRM 0.x or VRM 1.0)
    charScale.fwdSign = 1;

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
    if (safety) safety.cacheRestQuats(bones);
  };

  const setPrefs = (next) => { if (next && typeof next === "object") prefs = { ...prefs, ...next }; };

  const play = (id, opts = {}) => {
    const key = String(id || "").toLowerCase();
    const meta = (typeof EMOTE_CATALOG_META !== "undefined" && EMOTE_CATALOG_META[key]) || null;
    if (!meta) return false;
    const prevWasPhysics = Boolean(active && active.isPhysics);
    const preset = opts.physicsPreset || prefs.physicsPreset || "realistic";
    const speed = clamp(Number(opts.speed || prefs.emoteSpeed || 1.0), 0.7, 1.4);
    const isPhys = Boolean(meta.physics && physics && physics.has(key));
    const baseDur = isPhys ? physics.getMetrics(key, preset).durationSec : (meta.durationMs / 1000);
    if (safety) safety.clearDiag();
    active = {
      id: key, elapsed: 0, durationSec: baseDur / speed, side: opts.side || "right",
      speed, intensity: clamp(Number(opts.intensity || 1.0), 0.5, 1.3),
      preset, isPhysics: isPhys, lockBlink: meta.lockBlink || null,
      expression: meta.expression || null, loop: Boolean(opts.loop && meta.loopable),
      fadingOut: false, fadeOutTimer: 0,
      needsSpringReset: prevWasPhysics,
    };
    return true;
  };

  const stop = () => {
    if (active && !active.fadingOut) { active.fadingOut = true; active.fadeOutTimer = 0.22; }
  };

  const slerpBoneEuler = (bone, rx, ry, rz, w, key = "") => {
    if (!bone || w <= 0.001) return;
    if (safety && key && (key === "head" || key === "neck" || key === "spine" || key === "chest" || key === "hips")) {
      safety.slerpFromRest(bone, key, rx, ry, rz, w);
      return;
    }
    eTmp.set(rx, ry, rz, "XYZ");
    qTmp.setFromEuler(eTmp);
    bone.quaternion.slerp(qTmp, clamp(w, 0, 1));
  };

  const applyFingerPose = (side, pose, w) => {
    if (!hasFingers || !fingerMap[side] || w <= 0.01) return;
    const dir = (side === "left" ? 1 : -1) * -armDirSign;
    ["Thumb", "Index", "Middle", "Ring", "Little"].forEach((f) => {
      const pair = fingerMap[side][f];
      if (!pair || pose[f] === undefined) return;
      const curl = pose[f] * dir;
      if (f === "Thumb") {
        if (pair.p) slerpBoneEuler(pair.p, 0, curl * 0.5, curl * 0.22, w);
        if (pair.m) slerpBoneEuler(pair.m, 0, curl * 0.35, 0, w);
      } else {
        if (pair.p) slerpBoneEuler(pair.p, 0, 0, curl * 0.88, w);
        if (pair.m) slerpBoneEuler(pair.m, 0, 0, curl * 0.92, w);
      }
    });
  };

  // Aim a bone's child segment toward worldDir using minimal shortest-arc quaternion
  const aimBoneWorld = (vrm, bone, childBone, desiredDir, w) => {
    if (!bone || !childBone || w <= 0.001) return;
    vrm.scene.updateMatrixWorld(true);
    bone.getWorldPosition(vA);
    childBone.getWorldPosition(vB);
    vC.subVectors(vB, vA);
    if (vC.lengthSq() < 1e-6) return;
    vC.normalize();
    vD.copy(desiredDir).normalize();
    qDeltaW.setFromUnitVectors(vC, vD);
    bone.getWorldQuaternion(qCurW);
    qDeltaW.multiply(qCurW);
    if (bone.parent) {
      bone.parent.getWorldQuaternion(qParent);
      qParent.invert();
      qTmp.multiplyQuaternions(qParent, qDeltaW);
    } else {
      qTmp.copy(qDeltaW);
    }
    bone.quaternion.slerp(qTmp, clamp(w, 0, 1));
  };

  // Solve 2-bone arm IK directly in live world space (eliminates Euler axis bugs!)
  const solveArmToWorld = (vrm, side, targetWorld, poleHint, w) => {
    const upper = side === "left" ? bones.leftUpperArm : bones.rightUpperArm;
    const lower = side === "left" ? bones.leftLowerArm : bones.rightLowerArm;
    const hand = side === "left" ? bones.leftHand : bones.rightHand;
    if (!upper || !lower || !hand || w <= 0.001) return;
    vrm.scene.updateMatrixWorld(true);
    const pS = new THREE.Vector3(); upper.getWorldPosition(pS);
    const L1 = charScale.armL1; const L2 = charScale.armL2;
    const toT = new THREE.Vector3().subVectors(targetWorld, pS);
    const minD = Math.max(0.03, Math.abs(L1 - L2) + 0.015);
    const maxD = Math.max(minD + 0.01, L1 + L2 - 0.005);
    const d = clamp(toT.length(), minD, maxD);
    const dir = toT.lengthSq() > 1e-6 ? toT.normalize() : new THREE.Vector3(0, -1, 0);
    const pole = poleHint.clone();
    const pDot = pole.dot(dir);
    pole.addScaledVector(dir, -pDot);
    if (pole.lengthSq() < 1e-5) pole.set(side === "left" ? 1 : -1, -1, 0.2);
    pole.normalize();
    const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const elbow = pS.clone().addScaledVector(dir, cosA * L1).addScaledVector(pole, sinA * L1);
    const handClamped = pS.clone().addScaledVector(dir, d);
    const uDir = elbow.clone().sub(pS).normalize();
    const fDir = handClamped.clone().sub(elbow).normalize();
    aimBoneWorld(vrm, upper, lower, uDir, w);
    aimBoneWorld(vrm, lower, hand, fDir, w);
  };

  // Compute Megumi's live head/chest anchor frame (+X = char LEFT, -X = char RIGHT, +Z = FORWARD)
  const getAnchors = (vrm) => {
    vrm.scene.updateMatrixWorld(true);
    const head = new THREE.Vector3(0, 1.32, 0);
    const chest = new THREE.Vector3(0, 1.12, 0);
    const lSh = new THREE.Vector3(0.14, 1.22, 0);
    const rSh = new THREE.Vector3(-0.14, 1.22, 0);
    if (bones.head) bones.head.getWorldPosition(head);
    if (bones.chest) bones.chest.getWorldPosition(chest);
    else if (bones.spine) bones.spine.getWorldPosition(chest);
    if (bones.leftUpperArm) bones.leftUpperArm.getWorldPosition(lSh);
    if (bones.rightUpperArm) bones.rightUpperArm.getWorldPosition(rSh);
    const leftVec = new THREE.Vector3().subVectors(lSh, rSh).setY(0);
    if (leftVec.lengthSq() < 1e-5) leftVec.set(1, 0, 0); else leftVec.normalize();
    const upVec = new THREE.Vector3(0, 1, 0);
    const fwdVec = new THREE.Vector3().crossVectors(leftVec, upVec).normalize(); // +Z when left=+X, up=+Y
    // Ensure fwdVec points toward camera front (+Z world)
    if (fwdVec.z < 0) fwdVec.negate();
    const s = charScale.shoulderW;
    return {
      head, chest, lSh, rSh, L: leftVec, U: upVec, F: fwdVec, s,
      pt: (base, l, u, f) => base.clone().addScaledVector(leftVec, l * s).addScaledVector(upVec, u * s).addScaledVector(fwdVec, f * s),
    };
  };

  const update = ({ vrm, dt, t, mode, isSpeaking, exprTarget }) => {
    const safeDt = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0.016));

    if (!active && !isSpeaking && mode === "idle" && prefs.idleEnergy !== "calm") {
      idleCooldown -= safeDt * (prefs.idleEnergy === "energetic" ? 1.35 : 1.0);
      if (idleCooldown <= 0) {
        idleCooldown = 30 + Math.random() * 18;
        const pool = prefs.flirtyLevel === "off"
          ? ["nod_yes", "wave", "shrug"]
          : prefs.flirtyLevel === "playful"
            ? ["wink_left", "shy_smile", "wave", "peace"]
            : ["shy_smile", "nod_yes", "wave"];
        play(pool[Math.floor(Math.random() * pool.length)], { intensity: 0.78 });
      }
    }

    if (!active) {
      weight = Math.max(0, weight - safeDt * 5.0);
      const resetW = clamp(safeDt * 12.0, 0, 1);
      if (safety) safety.resetBoneToRest(bones.neck, "neck", resetW);
      ["leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "leftFoot", "rightFoot"].forEach((n) => {
        if (bones[n]) slerpBoneEuler(bones[n], 0, 0, 0, resetW);
      });
      return { active: false, isPhysics: false, ownsArms: false, hipsYOffset: 0, blinkLocks: null };
    }

    if (active.needsSpringReset && safety) {
      safety.resetBoneToRest(bones.hips, "hips", 1.0);
      safety.resetBoneToRest(bones.neck, "neck", 1.0);
      safety.resetSpringBones(vrm);
      active.needsSpringReset = false;
    }

    active.elapsed += safeDt * active.speed;
    const p = clamp(active.elapsed / Math.max(0.15, active.durationSec * active.speed), 0, 1);

    if (active.fadingOut) {
      active.fadeOutTimer -= safeDt;
      weight = clamp(active.fadeOutTimer / 0.22, 0, 1);
      if (active.fadeOutTimer <= 0) {
        active = null; weight = 0;
        return { active: false, isPhysics: false, ownsArms: false, hipsYOffset: 0, blinkLocks: null };
      }
    } else {
      const inW = smoothstep(p / 0.18);
      const outW = active.loop ? 1 : smoothstep((1 - p) / 0.22);
      weight = Math.min(inW, outW) * active.intensity;
    }

    const w = clamp(weight, 0, 1);
    const k = active.id;
    let hipsYOffset = 0;
    let blinkLocks = null;
    if (active.lockBlink === "left") blinkLocks = { left: true, right: false };
    else if (active.lockBlink === "right") blinkLocks = { left: false, right: true };

    if (active.expression && exprTarget) {
      Object.keys(active.expression).forEach((ek) => {
        if (isSpeaking && ["aa", "ih", "ou", "ee", "oh"].indexOf(ek) !== -1) return;
        const val = active.expression[ek] * (ek.indexOf("blink") === 0 ? clamp(w * 1.45, 0, 1) : w);
        exprTarget[ek] = Math.max(exprTarget[ek] || 0, val);
      });
    }

    // ── 1. Physics Stunts (CoM hips pivot, verified backward/forward pitch signs!) ──
    if (active.isPhysics && physics) {
      const f = physics.evaluate(k, active.elapsed, active.preset);
      hipsYOffset = Math.max(-0.20, f.hipsY);
      if (bones.hips) {
        bones.hips.position.y = Math.max(baseHipsPos.y - 0.18, baseHipsPos.y + hipsYOffset);
        // Right-hand rule (+X = char LEFT, +Z = char FWD):
        // backflip (flipDir=-1) => negative pitch tips head BACK toward -Z!
        // frontflip (flipDir=+1) => positive pitch tips head FWD toward +Z!
        slerpBoneEuler(bones.hips, f.pitchX, f.yawY, 0, 1.0);
      }
      vrm.scene.position.y = baseVrmY;
      // Legs: upperLeg -X lifts knee FORWARD (+Z); lowerLeg +X bends shin BACKWARD (-Z)!
      slerpBoneEuler(bones.leftUpperLeg, -f.kneeBend * 0.95, 0, 0, 1.0);
      slerpBoneEuler(bones.rightUpperLeg, -f.kneeBend * 0.95, 0, 0, 1.0);
      slerpBoneEuler(bones.leftLowerLeg, f.kneeBend * 1.15, 0, 0, 1.0);
      slerpBoneEuler(bones.rightLowerLeg, f.kneeBend * 1.15, 0, 0, 1.0);
      slerpBoneEuler(bones.leftFoot, -f.kneeBend * 0.18, 0, 0, 1.0);
      slerpBoneEuler(bones.rightFoot, -f.kneeBend * 0.18, 0, 0, 1.0);
      slerpBoneEuler(bones.spine, f.tuck * 0.34, 0, 0, 1.0);
      const a = getAnchors(vrm);
      const lift = clamp(f.armDrive, -0.5, 1.2);
      const tL = a.pt(a.lSh, 0.35, -0.4 + lift * 1.25, 0.65 - f.tuck * 0.35);
      const tR = a.pt(a.rSh, -0.35, -0.4 + lift * 1.25, 0.65 - f.tuck * 0.35);
      solveArmToWorld(vrm, "left", tL, new THREE.Vector3(0.8, -0.2, 0.5), 0.9);
      solveArmToWorld(vrm, "right", tR, new THREE.Vector3(-0.8, -0.2, 0.5), 0.9);
      // Damp skirt spring-bones gently while inverted during flips so skirt stays neat
      if (Math.abs(f.pitchX) > 1.0 && Math.abs(f.pitchX) < Math.PI * 2 - 1.0 && safety) {
        if (Math.abs(f.tuck) > 0.65) safety.resetSpringBones(vrm);
      }
      if (f.done) {
        if (safety) { safety.resetBoneToRest(bones.hips, "hips", 1.0); safety.resetSpringBones(vrm); }
        active = null; weight = 0;
      }
      return { active: true, isPhysics: true, ownsArms: true, hipsYOffset, blinkLocks };
    }

    // ── 2. Calibrated 2-Bone IK Anatomical Poses ──
    const hold = p < 0.18 ? easeOutBack(p / 0.18) : p > 0.80 ? smoothstep((1 - p) / 0.20) : 1;
    const hw = clamp(w * Math.min(1, hold), 0, 1);
    const a = getAnchors(vrm);
    const pOutR = new THREE.Vector3(-0.9, -0.45, 0.28);
    const pOutL = new THREE.Vector3(0.9, -0.45, 0.28);
    const pLowR = new THREE.Vector3(-0.55, -0.8, 0.35);
    const pLowL = new THREE.Vector3(0.55, -0.8, 0.35);

    if (k === "wink_left" || k === "wink_right") {
      const dir = k === "wink_left" ? 1 : -1;
      slerpBoneEuler(bones.head, -0.05, -0.10 * dir, 0.16 * dir, hw, "head");
      slerpBoneEuler(bones.neck, 0, -0.04 * dir, 0.05 * dir, hw, "neck");
      const side = k === "wink_left" ? "left" : "right";
      const tgt = a.pt(a.head, 0.55 * dir, -0.05, 0.32);
      solveArmToWorld(vrm, side, tgt, k === "wink_left" ? pOutL : pOutR, hw * 0.9);
    } else if (k === "flying_kiss") {
      const blow = smoothstep((p - 0.38) / 0.40);
      slerpBoneEuler(bones.head, -0.05 - blow * 0.05, -0.08, -0.10, hw, "head");
      const lips = a.pt(a.head, -0.05, -0.10, 0.72);
      const fwd = a.pt(a.head, -0.20, -0.06, 1.52);
      vTarget.lerpVectors(lips, fwd, blow);
      solveArmToWorld(vrm, "right", vTarget, pLowR, hw);
      if (!isSpeaking && exprTarget && p > 0.18 && p < 0.56) {
        exprTarget.ou = Math.max(exprTarget.ou || 0, 0.50 * Math.sin(((p - 0.18) / 0.38) * Math.PI));
      }
      applyFingerPose("right", { Thumb: 0.06, Index: 0.06, Middle: 0.06, Ring: 0.10, Little: 0.12 }, hw);
    } else if (k === "shy_smile") {
      slerpBoneEuler(bones.spine, 0.08, 0, 0, hw, "spine");
      slerpBoneEuler(bones.head, 0.14, 0.16, 0.14, hw, "head");
      solveArmToWorld(vrm, "left", a.pt(a.chest, 0.16, -0.35, 0.62), pLowL, hw);
      solveArmToWorld(vrm, "right", a.pt(a.chest, -0.16, -0.35, 0.62), pLowR, hw);
    } else if (k === "finger_heart") {
      slerpBoneEuler(bones.head, -0.04, 0, -0.10, hw, "head");
      // Open symmetrical heart framing in front of upper chest (no crossed overlap)
      solveArmToWorld(vrm, "left", a.pt(a.chest, 0.24, 0.22, 0.84), pOutL, hw);
      solveArmToWorld(vrm, "right", a.pt(a.chest, -0.24, 0.22, 0.84), pOutR, hw);
      applyFingerPose("right", { Thumb: 0.12, Index: 0.16, Middle: 0.88, Ring: 0.94, Little: 1.0 }, hw);
      applyFingerPose("left", { Thumb: 0.12, Index: 0.16, Middle: 0.88, Ring: 0.94, Little: 1.0 }, hw);
    } else if (k === "peace") {
      slerpBoneEuler(bones.head, -0.04, -0.06, -0.14, hw, "head");
      solveArmToWorld(vrm, "right", a.pt(a.head, -0.58, 0.12, 0.42), pOutR, hw);
      applyFingerPose("right", { Thumb: 0.85, Index: 0.02, Middle: 0.02, Ring: 1.0, Little: 1.05 }, hw);
    } else if (k === "wave") {
      const wag = Math.sin(t * 9.5) * 0.26;
      slerpBoneEuler(bones.head, -0.04, 0, -0.07, hw, "head");
      slerpBoneEuler(bones.spine, 0, 0, -0.04, hw, "spine");
      const tgt = a.pt(a.rSh, -0.82 + wag, 0.98, 0.48);
      solveArmToWorld(vrm, "right", tgt, new THREE.Vector3(-0.9, -0.5, 0.15), hw);
      applyFingerPose("right", { Thumb: 0.05, Index: 0.04, Middle: 0.04, Ring: 0.06, Little: 0.08 }, hw);
    } else if (k === "raise_hand") {
      const useL = active.side === "left" || active.side === "both";
      const useR = active.side === "right" || active.side === "both";
      if (useR) solveArmToWorld(vrm, "right", a.pt(a.rSh, -0.16, 1.55, 0.26), new THREE.Vector3(-0.7, 0.1, -0.3), hw);
      if (useL) solveArmToWorld(vrm, "left", a.pt(a.lSh, 0.16, 1.55, 0.26), new THREE.Vector3(0.7, 0.1, -0.3), hw);
    } else if (k === "nod_yes") {
      slerpBoneEuler(bones.head, Math.sin(p * Math.PI * 4) * 0.24, 0, 0, w, "head");
    } else if (k === "shake_no") {
      slerpBoneEuler(bones.head, 0, Math.sin(p * Math.PI * 4) * 0.30, 0, w, "head");
    } else if (k === "bow") {
      slerpBoneEuler(bones.spine, 0.44, 0, 0, hw, "spine");
      slerpBoneEuler(bones.chest, 0.20, 0, 0, hw, "chest");
      slerpBoneEuler(bones.head, 0.16, 0, 0, hw, "head");
      solveArmToWorld(vrm, "left", a.pt(a.chest, 0.08, -0.45, 0.58), pLowL, hw * 0.8);
      solveArmToWorld(vrm, "right", a.pt(a.chest, -0.08, -0.45, 0.58), pLowR, hw * 0.8);
    } else if (k === "shrug") {
      slerpBoneEuler(bones.head, 0, 0, 0.14, hw, "head");
      solveArmToWorld(vrm, "left", a.pt(a.lSh, 0.68, -0.25, 0.65), pLowL, hw);
      solveArmToWorld(vrm, "right", a.pt(a.rSh, -0.68, -0.25, 0.65), pLowR, hw);
    } else if (k === "think_chin") {
      slerpBoneEuler(bones.head, -0.05, -0.08, 0.11, hw, "head");
      solveArmToWorld(vrm, "right", a.pt(a.head, -0.06, -0.18, 0.46), pLowR, hw);
    } else if (k === "cross_arms") {
      slerpBoneEuler(bones.chest, -0.04, 0, 0, hw, "chest");
      slerpBoneEuler(bones.head, -0.04, 0, -0.06, hw, "head");
      solveArmToWorld(vrm, "left", a.pt(a.chest, -0.36, -0.04, 0.72), pLowL, hw);
      solveArmToWorld(vrm, "right", a.pt(a.chest, 0.36, 0.02, 0.82), pLowR, hw);
    } else if (k === "salute") {
      slerpBoneEuler(bones.spine, -0.04, 0, 0, hw, "spine");
      slerpBoneEuler(bones.head, -0.04, 0, 0, hw, "head");
      // Right hand cleanly at outer right forehead/brow, elbow flared outward!
      solveArmToWorld(vrm, "right", a.pt(a.head, -0.38, 0.44, 0.46), new THREE.Vector3(-1.0, -0.1, 0.15), hw);
      applyFingerPose("right", { Thumb: 0.20, Index: 0.03, Middle: 0.03, Ring: 0.03, Little: 0.03 }, hw);
    } else if (k === "clap") {
      const gap = 0.04 + Math.abs(Math.sin(t * 8.2)) * 0.30;
      solveArmToWorld(vrm, "left", a.pt(a.chest, gap, 0.08, 0.86), pOutL, hw);
      solveArmToWorld(vrm, "right", a.pt(a.chest, -gap, 0.08, 0.86), pOutR, hw);
      slerpBoneEuler(bones.head, Math.sin(t * 8.2) * 0.04, 0, 0, hw, "head");
    } else if (k === "thumbs_up") {
      slerpBoneEuler(bones.head, -0.04, 0, -0.08, hw, "head");
      solveArmToWorld(vrm, "right", a.pt(a.rSh, -0.28, 0.08, 1.02), pLowR, hw);
      applyFingerPose("right", { Thumb: 0.0, Index: 1.05, Middle: 1.08, Ring: 1.1, Little: 1.12 }, hw);
    } else if (k === "cheer_pump") {
      const pump = Math.sin(t * 9.0) * 0.28;
      hipsYOffset = Math.max(0, Math.abs(Math.sin(t * 4.5)) * 0.04) * hw;
      if (bones.hips) bones.hips.position.y = baseHipsPos.y + hipsYOffset;
      solveArmToWorld(vrm, "left", a.pt(a.lSh, 0.38, 1.15 + pump, 0.38), pOutL, hw);
      solveArmToWorld(vrm, "right", a.pt(a.rSh, -0.38, 1.15 - pump, 0.38), pOutR, hw);
    } else if (k === "dance_groove") {
      const g1 = Math.sin(t * 5.8); const g2 = Math.cos(t * 2.9);
      hipsYOffset = Math.max(0, Math.abs(g1) * 0.03) * hw;
      if (bones.hips) {
        bones.hips.position.y = baseHipsPos.y + hipsYOffset;
        slerpBoneEuler(bones.hips, 0, g2 * 0.22, g2 * 0.09, hw, "hips");
      }
      slerpBoneEuler(bones.spine, 0.04, -g2 * 0.14, -g2 * 0.07, hw, "spine");
      solveArmToWorld(vrm, "left", a.pt(a.lSh, 0.52, 0.15 + g1 * 0.65, 0.72), pOutL, hw);
      solveArmToWorld(vrm, "right", a.pt(a.rSh, -0.52, 0.15 - g1 * 0.65, 0.72), pOutR, hw);
      slerpBoneEuler(bones.head, g1 * 0.06, g2 * 0.14, g2 * 0.09, hw, "head");
    } else if (k === "facepalm") {
      slerpBoneEuler(bones.spine, 0.16, 0, 0, hw, "spine");
      slerpBoneEuler(bones.head, 0.20, 0, -0.08, hw, "head");
      solveArmToWorld(vrm, "right", a.pt(a.head, -0.06, 0.22, 0.48), pLowR, hw);
    } else if (k === "laugh_bounce") {
      const ch = Math.sin(t * 14.0);
      hipsYOffset = Math.max(0, ch * 0.025) * hw;
      if (bones.hips) bones.hips.position.y = baseHipsPos.y + hipsYOffset;
      slerpBoneEuler(bones.chest, ch * 0.08, 0, 0, hw, "chest");
      slerpBoneEuler(bones.head, -0.14 + ch * 0.05, 0, 0, hw, "head");
      solveArmToWorld(vrm, "left", a.pt(a.chest, 0.32, -0.25, 0.62), pLowL, hw * 0.7);
      solveArmToWorld(vrm, "right", a.pt(a.chest, -0.32, -0.25, 0.62), pLowR, hw * 0.7);
    } else if (k === "sad_pout") {
      slerpBoneEuler(bones.spine, 0.14, 0, 0, hw, "spine");
      slerpBoneEuler(bones.head, 0.20, 0, 0.08, hw, "head");
      solveArmToWorld(vrm, "left", a.pt(a.chest, 0.28, -0.58, 0.35), pLowL, hw * 0.75);
      solveArmToWorld(vrm, "right", a.pt(a.chest, -0.28, -0.58, 0.35), pLowR, hw * 0.75);
    } else if (k === "flex_muscle") {
      slerpBoneEuler(bones.chest, -0.08, 0, 0, hw, "chest");
      // Upper arms horizontal at shoulder level, elbows out, forearms curled inward
      solveArmToWorld(vrm, "left", a.pt(a.lSh, 0.72, 0.36, 0.36), new THREE.Vector3(1.0, -0.55, 0.0), hw);
      solveArmToWorld(vrm, "right", a.pt(a.rSh, -0.72, 0.36, 0.36), new THREE.Vector3(-1.0, -0.55, 0.0), hw);
      applyFingerPose("left", { Thumb: 0.9, Index: 1.05, Middle: 1.08, Ring: 1.1, Little: 1.12 }, hw);
      applyFingerPose("right", { Thumb: 0.9, Index: 1.05, Middle: 1.08, Ring: 1.1, Little: 1.12 }, hw);
    }

    if (safety) safety.enforceHeadFacingFront(vrm, bones, active.isPhysics, k, p);
    if (p >= 1) {
      if (active.loop && !active.fadingOut) active.elapsed = 0;
      else { active = null; weight = 0; }
    }
    return { active: Boolean(active), isPhysics: false, ownsArms: k !== "nod_yes" && k !== "shake_no", hipsYOffset, blinkLocks };
  };

  const getBlinkLocks = () => {
    if (!active || !active.lockBlink) return null;
    return active.lockBlink === "left" ? { left: true, right: false } : { left: false, right: true };
  };

  return { init, setPrefs, play, stop, update, isActive: () => Boolean(active), isPhysicsActive: () => Boolean(active && active.isPhysics), getBlinkLocks, getHasFingers: () => hasFingers };
};
`;
