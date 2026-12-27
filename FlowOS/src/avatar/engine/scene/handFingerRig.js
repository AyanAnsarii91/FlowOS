/**
 * Lightweight procedural hand & finger curl rig + damped spring helpers.
 * Pure JS math exported for Node unit tests AND embedded as inline WebView JS
 * so megumi.vrm hands look relaxed and expressive (< 0.15ms/frame).
 */

export const expDamp = (cur, target, lambda = 5.2, dt = 0.016) => {
  const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0.016));
  const safeCur = Number.isFinite(cur) ? cur : 0;
  const safeTgt = Number.isFinite(target) ? target : 0;
  const alpha = 1 - Math.exp(-Math.max(0.1, lambda) * safeDt);
  return safeCur + (safeTgt - safeCur) * alpha;
};

/**
 * Pure target calculator (unit-testable): relaxed progressive finger curls
 * (index -> little) with subtle speaking open-palm release & thinking softness.
 */
export const computeFingerCurlTargets = (mode = "idle", speechPulse = 0, t = 0) => {
  const pulse = Math.max(0, Math.min(1, Number(speechPulse) || 0));
  const breathe = Math.sin((Number(t) || 0) * 1.15) * 0.03;
  const isSpeak = mode === "speaking";
  const isThink = mode === "thinking";
  const openShift = isSpeak ? -0.10 * pulse : isThink ? 0.06 : 0;

  return {
    thumb: Math.max(0.08, Math.min(0.55, 0.22 + openShift * 0.5 + breathe)),
    index: Math.max(0.08, Math.min(0.85, 0.20 + openShift + breathe)),
    middle: Math.max(0.10, Math.min(0.95, 0.29 + openShift + breathe)),
    ring: Math.max(0.12, Math.min(1.05, 0.36 + openShift + breathe)),
    little: Math.max(0.14, Math.min(1.15, 0.44 + openShift + breathe)),
  };
};

export const HAND_FINGER_RIG_JS = `
const createHandFingerRig = ({ getBone }) => {
  const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Little"];
  const JOINTS = ["Proximal", "Intermediate", "Distal"];
  let bones = { left: {}, right: {} };
  let cur = { left: 0.25, right: 0.25 };
  let wristCur = { lx: 0, lz: 0, rx: 0, rz: 0 };

  const damp = (c, tgt, lambda, dt) => {
    const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0.016));
    const a = 1 - Math.exp(-Math.max(0.1, lambda) * safeDt);
    return c + (tgt - c) * a;
  };

  const init = (vrm) => {
    bones = { left: {}, right: {} };
    ["left", "right"].forEach((side) => {
      FINGERS.forEach((f) => {
        bones[side][f] = {};
        JOINTS.forEach((j) => {
          const name = side + f + (f === "Thumb" && j === "Proximal" ? "Metacarpal" : j);
          const node = getBone(vrm, side + f + j) || (f === "Thumb" && j === "Proximal" ? getBone(vrm, name) : null);
          if (node) bones[side][f][j] = node;
        });
      });
    });
  };

  const applySide = (side, sign, baseOpen, scale, armDirSign) => {
    const map = bones[side];
    if (!map) return;
    const base = {
      Thumb: Math.max(0.08, Math.min(0.55, 0.22 + baseOpen * 0.5)),
      Index: Math.max(0.08, Math.min(0.85, 0.20 + baseOpen)),
      Middle: Math.max(0.10, Math.min(0.95, 0.29 + baseOpen)),
      Ring: Math.max(0.12, Math.min(1.05, 0.36 + baseOpen)),
      Little: Math.max(0.14, Math.min(1.15, 0.44 + baseOpen)),
    };
    const curlDir = sign * -armDirSign;
    FINGERS.forEach((f) => {
      const fObj = map[f];
      if (!fObj) return;
      const v = base[f] * scale;
      if (f === "Thumb") {
        if (fObj.Proximal) { fObj.Proximal.rotation.y = curlDir * v * 0.45; fObj.Proximal.rotation.z = curlDir * v * 0.22; }
        if (fObj.Intermediate) fObj.Intermediate.rotation.y = curlDir * v * 0.35;
        if (fObj.Distal) fObj.Distal.rotation.y = curlDir * v * 0.28;
      } else {
        if (fObj.Proximal) fObj.Proximal.rotation.z = curlDir * v * 0.85;
        if (fObj.Intermediate) fObj.Intermediate.rotation.z = curlDir * v * 0.95;
        if (fObj.Distal) fObj.Distal.rotation.z = curlDir * v * 0.65;
      }
    });
  };

  const update = ({ dt, t, mode, speechPulse, idleBones, armDirSign }) => {
    const pulse = Math.max(0, Math.min(1, Number(speechPulse) || 0));
    const breath = Math.sin(t * 1.15) * 0.03;
    const isSpeak = mode === "speaking";
    const isThink = mode === "thinking";

    const tgtL = isSpeak ? -0.05 * pulse + breath : isThink ? 0.04 + breath : breath;
    const tgtR = isSpeak ? -0.13 * pulse + breath : isThink ? 0.09 + breath : breath;
    cur.left = damp(cur.left, tgtL, 6.0, dt);
    cur.right = damp(cur.right, tgtR, 6.0, dt);

    applySide("left", 1, cur.left, 1.0, armDirSign || -1);
    applySide("right", -1, cur.right, 1.0, armDirSign || -1);

    // Subtle lagged wrist follow-through (never locked stiff straight down!)
    const wLX = isSpeak ? -0.08 * pulse + Math.sin(t * 1.8) * 0.03 : 0.02;
    const wLZ = armDirSign * (0.06 + (isSpeak ? 0.05 * pulse : 0));
    const wRX = isSpeak ? -0.14 * pulse + Math.sin(t * 2.1 + 1.2) * 0.05 : (isThink ? -0.12 : 0.02);
    const wRZ = -armDirSign * (0.06 + (isThink ? 0.14 : isSpeak ? 0.08 * pulse : 0));
    wristCur.lx = damp(wristCur.lx, wLX, 4.6, dt);
    wristCur.lz = damp(wristCur.lz, wLZ, 4.6, dt);
    wristCur.rx = damp(wristCur.rx, wRX, 4.6, dt);
    wristCur.rz = damp(wristCur.rz, wRZ, 4.6, dt);

    if (idleBones && idleBones.leftHand) {
      idleBones.leftHand.rotation.x = wristCur.lx;
      idleBones.leftHand.rotation.z = wristCur.lz;
    }
    if (idleBones && idleBones.rightHand) {
      idleBones.rightHand.rotation.x = wristCur.rx;
      idleBones.rightHand.rotation.z = wristCur.rz;
    }
  };

  return { init, update };
};
`;
