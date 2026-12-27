/**
 * Pure anatomical safety, rest-pose quaternion helpers & WebView forward-vector guards
 * for FlowOS VRM Avatar emotes (keeps emoteRunner.js strictly < 500L, emotes/ at 5/5).
 *
 * Guarantees that across ALL 23 non-stunt emotes:
 * - Local head+neck pitch (|x| <= 0.42 rad ~24°), yaw (|y| <= 0.62 rad ~35°), roll (|z| <= 0.38 rad ~22°)
 * - Head forward vector stays facing the viewer (dot(headFwd, frontDir) > 0.6)
 * - Bones always slerp from cached restQuat (zero frame-over-frame accumulation/flip!)
 */

export const HEAD_LIMITS = {
  maxPitch: 0.42, // ~24 deg (prevents burying face into bangs/chest or flipping back)
  maxYaw: 0.62,   // ~35 deg (prevents turning to show back hair)
  maxRoll: 0.38,  // ~22 deg (keeps cute head tilt anatomical)
};

export const clampHeadEuler = (rx = 0, ry = 0, rz = 0) => {
  const c = (v, lim) => Math.max(-lim, Math.min(lim, Number.isFinite(v) ? v : 0));
  return {
    x: c(rx, HEAD_LIMITS.maxPitch),
    y: c(ry, HEAD_LIMITS.maxYaw),
    z: c(rz, HEAD_LIMITS.maxRoll),
  };
};

/**
 * Pure XYZ Euler forward-vector check for Node unit tests:
 * Given character rest forward (0, 0, +1), rotates by head+neck local XYZ Euler
 * and returns { fwd: {x, y, z}, dotFront }.
 */
export const computeHeadForwardDot = (headEuler = {}, neckEuler = {}) => {
  const x = (Number(headEuler.x) || 0) + (Number(neckEuler.x) || 0);
  const y = (Number(headEuler.y) || 0) + (Number(neckEuler.y) || 0);
  const z = (Number(headEuler.z) || 0) + (Number(neckEuler.z) || 0);
  const cx = Math.cos(x); const sx = Math.sin(x);
  const cy = Math.cos(y); const sy = Math.sin(y);
  const cz = Math.cos(z); const sz = Math.sin(z);
  // Rotate (0, 0, 1) by Rx -> Ry -> Rz (approx matching Three.js XYZ extrinsic order)
  const x1 = 0;
  const y1 = -sx;
  const z1 = cx;
  const x2 = x1 * cy + z1 * sy;
  const y2 = y1;
  const z2 = -x1 * sy + z1 * cy;
  const fx = x2 * cz - y2 * sz;
  const fy = x2 * sz + y2 * cz;
  const fz = z2;
  return { fwd: { x: fx, y: fy, z: fz }, dotFront: fz };
};

/** Pure JS 2-bone Law-of-Cosines IK solver (unit-testable in Node!). */
export const solveTwoBoneIk = (shoulder, target, poleDir, len1, len2) => {
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
  const scale = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const len = (a) => Math.sqrt(dot(a, a));
  const norm = (a) => { const l = len(a); return l > 1e-6 ? scale(a, 1 / l) : { x: 0, y: -1, z: 0 }; };
  const toTgt = sub(target, shoulder);
  const minDist = Math.max(0.03, Math.abs(len1 - len2) + 0.015);
  const maxDist = Math.max(minDist + 0.01, len1 + len2 - 0.005);
  const d = Math.max(minDist, Math.min(maxDist, len(toTgt)));
  const dir = norm(toTgt);
  const orthoRaw = sub(poleDir, scale(dir, dot(poleDir, dir)));
  const ortho = len(orthoRaw) > 1e-5 ? norm(orthoRaw) : { x: 0, y: -1, z: 0 };
  const cosA = Math.max(-1, Math.min(1, (len1 * len1 + d * d - len2 * len2) / (2 * len1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const elbow = add(shoulder, add(scale(dir, cosA * len1), scale(ortho, sinA * len1)));
  const clampedHand = add(shoulder, scale(dir, d));
  return { elbow, hand: clampedHand, upperDir: norm(sub(elbow, shoulder)), foreDir: norm(sub(clampedHand, elbow)), dist: d };
};

export const EMOTE_SAFETY_JS = `
const createEmoteSafety = ({ THREE, post }) => {
  const LIMITS = ${JSON.stringify(HEAD_LIMITS)};
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const restQuats = {};
  const qTarget = new THREE.Quaternion();
  const qOffset = new THREE.Quaternion();
  const qHeadW = new THREE.Quaternion();
  const eSafe = new THREE.Euler();
  const vFwd = new THREE.Vector3();
  const vCamFwd = new THREE.Vector3(0, 0, 1);
  let lastDiagKey = "";

  const cacheRestQuats = (bones) => {
    ["hips", "spine", "chest", "upperChest", "neck", "head"].forEach((k) => {
      if (bones[k]) restQuats[k] = bones[k].quaternion.clone();
    });
  };

  // Safe local rotation relative to cached restQuat (zero frame-over-frame accumulation!)
  const slerpFromRest = (bone, key, rx, ry, rz, w) => {
    if (!bone || w <= 0.001) return;
    let x = Number.isFinite(rx) ? rx : 0;
    let y = Number.isFinite(ry) ? ry : 0;
    let z = Number.isFinite(rz) ? rz : 0;
    if (key === "head" || key === "neck") {
      x = clamp(x, -LIMITS.maxPitch, LIMITS.maxPitch);
      y = clamp(y, -LIMITS.maxYaw, LIMITS.maxYaw);
      z = clamp(z, -LIMITS.maxRoll, LIMITS.maxRoll);
    }
    eSafe.set(x, y, z, "XYZ");
    qOffset.setFromEuler(eSafe);
    if (restQuats[key]) qTarget.multiplyQuaternions(restQuats[key], qOffset);
    else qTarget.copy(qOffset);
    bone.quaternion.slerp(qTarget, clamp(w, 0, 1));
  };

  const resetBoneToRest = (bone, key, w = 1.0) => {
    if (!bone || !restQuats[key]) return;
    if (w >= 0.999) bone.quaternion.copy(restQuats[key]);
    else bone.quaternion.slerp(restQuats[key], clamp(w, 0, 1));
  };

  // Enforce front-facing safety net on all non-stunt emotes so face never flips backward
  const enforceHeadFacingFront = (vrm, bones, isPhysics, emoteId, p) => {
    if (isPhysics || !bones.head) return 1;
    vrm.scene.updateMatrixWorld(true);
    bones.head.getWorldQuaternion(qHeadW);
    // In VRM 0.x after rotateVRM0 (scene.y = PI), local +Z points along camera +Z?
    // Test raw local forward against scene forward to be 100% VRM 0.x/1.0 agnostic!
    vFwd.set(0, 0, 1).applyQuaternion(qHeadW);
    if (vrm.scene && Math.abs(vrm.scene.rotation.y) > 1.5) vFwd.negate();
    const dot = vFwd.dot(vCamFwd);
    if (dot < 0.6) {
      resetBoneToRest(bones.neck, "neck", 1.0);
      resetBoneToRest(bones.head, "head", 1.0);
      vrm.scene.updateMatrixWorld(true);
      bones.head.getWorldQuaternion(qHeadW);
      vFwd.set(0, 0, 1).applyQuaternion(qHeadW);
      if (vrm.scene && Math.abs(vrm.scene.rotation.y) > 1.5) vFwd.negate();
    }
    // Emit one concise diagnostic line per emote near peak (p ~ 0.45..0.55)
    const diagKey = emoteId + ":" + (p > 0.4 ? "peak" : "start");
    if (typeof post === "function" && p >= 0.42 && p <= 0.58 && lastDiagKey !== diagKey) {
      lastDiagKey = diagKey;
      const hr = bones.head.rotation;
      const nr = bones.neck ? bones.neck.rotation : { x: 0, y: 0, z: 0 };
      const hipr = bones.hips ? bones.hips.rotation : { x: 0, y: 0, z: 0 };
      const fmt = (n) => (Number.isFinite(n) ? n.toFixed(2) : "NaN");
      post("log", {
        level: "warn",
        message: "[EmoteDiag] id=" + emoteId +
          " headFwd=(" + fmt(vFwd.x) + "," + fmt(vFwd.y) + "," + fmt(vFwd.z) + ")" +
          " dot=" + fmt(vFwd.dot(vCamFwd)) +
          " headRot=(" + fmt(hr.x) + "," + fmt(hr.y) + "," + fmt(hr.z) + ")" +
          " neckRot=(" + fmt(nr.x) + "," + fmt(nr.y) + "," + fmt(nr.z) + ")" +
          " hipsRot=(" + fmt(hipr.x) + "," + fmt(hipr.y) + "," + fmt(hipr.z) + ")" +
          " sceneRotY=" + fmt(vrm.scene.rotation.y),
      });
    }
    return vFwd.dot(vCamFwd);
  };

  const resetSpringBones = (vrm) => {
    try {
      if (vrm && vrm.springBoneManager && typeof vrm.springBoneManager.reset === "function") {
        vrm.springBoneManager.reset();
      }
    } catch (_e) {}
  };

  const clearDiag = () => { lastDiagKey = ""; };

  return { cacheRestQuats, slerpFromRest, resetBoneToRest, enforceHeadFacingFront, resetSpringBones, clearDiag };
};
`;
