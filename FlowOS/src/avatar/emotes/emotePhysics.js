/**
 * Pure deterministic SI kinematics engine for FlowOS VRM Avatar stunts.
 * - Real gravity g = 9.81 m/s^2 with optional "realistic" | "anime_snappy" time-scale.
 * - 4-phase biomechanics: anticipation crouch -> takeoff impulse -> airborne CoM flip
 *   with conservation of angular momentum L = I(t) * omega(t) (exact ±2*PI integral!)
 *   -> critically damped spring landing (zeta ~ 0.82), clamped ground plane y >= 0.
 * Reusable in Node unit tests AND embedded inline in AvatarWebView via EMOTE_PHYSICS_JS.
 */

export const GRAVITY_MPS2 = 9.81;
export const MAX_FRAME_DT = 0.05;

export const STUNT_SPECS = {
  jump: {
    peakHeight: 0.55,
    anticipationSec: 0.18,
    takeoffSec: 0.06,
    landingSec: 0.24,
    flipDir: 0,
    spinRad: 0,
  },
  backflip: {
    peakHeight: 0.95,
    anticipationSec: 0.19,
    takeoffSec: 0.06,
    landingSec: 0.26,
    flipDir: -1, // pitch backward around hips/CoM
    spinRad: 0,
  },
  frontflip: {
    peakHeight: 0.95,
    anticipationSec: 0.19,
    takeoffSec: 0.06,
    landingSec: 0.26,
    flipDir: 1, // pitch forward around hips/CoM
    spinRad: 0,
  },
  spin_360: {
    peakHeight: 0.22,
    anticipationSec: 0.12,
    takeoffSec: 0.05,
    landingSec: 0.18,
    flipDir: 0,
    spinRad: Math.PI * 2,
  },
};

export const clampFrameDt = (dt) => {
  const n = Number(dt);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_FRAME_DT, n);
};

export const getPhysicsTimeScale = (preset = "realistic") =>
  preset === "anime_snappy" ? 1.28 : 1.0;

/**
 * Computes derived SI trajectory parameters for a stunt spec.
 */
export const computeStuntMetrics = (stuntId = "jump", preset = "realistic") => {
  const spec = STUNT_SPECS[stuntId] || STUNT_SPECS.jump;
  const g = GRAVITY_MPS2;
  const h = spec.peakHeight;
  const v0 = Math.sqrt(2 * g * h);
  const flightSec = (2 * v0) / g;
  const timeScale = getPhysicsTimeScale(preset);
  const rawTotalSec = spec.anticipationSec + spec.takeoffSec + flightSec + spec.landingSec;
  return {
    id: stuntId,
    g,
    peakHeight: h,
    v0,
    flightSec,
    anticipationSec: spec.anticipationSec,
    takeoffSec: spec.takeoffSec,
    landingSec: spec.landingSec,
    flipDir: spec.flipDir,
    spinRad: spec.spinRad,
    timeScale,
    rawTotalSec,
    durationSec: rawTotalSec / timeScale,
  };
};

/**
 * Normalized moment of inertia I(u) for airborne phase u in [0, 1].
 * Extended body I ~ 1.0 at takeoff/touchdown, tucked body I ~ 0.36 mid-air.
 */
export const inertiaFactorAt = (u) => {
  const cu = Math.max(0, Math.min(1, u));
  // Smooth bell tuck factor (0 extended -> 1 tight tuck -> 0 extended)
  const tuck = Math.pow(Math.sin(cu * Math.PI), 1.35);
  return 1.0 - 0.64 * tuck;
};

/**
 * Analytical-grid normalization so integral_0^T omega(t) dt === flipDir * 2*PI exactly.
 */
export const buildAngularFlipProfile = (samples = 240) => {
  const n = Math.max(64, samples);
  const invI = new Array(n + 1);
  const cum = new Array(n + 1);
  cum[0] = 0;
  for (let i = 0; i <= n; i += 1) {
    const u = i / n;
    invI[i] = 1 / inertiaFactorAt(u);
    if (i > 0) cum[i] = cum[i - 1] + 0.5 * (invI[i - 1] + invI[i]) * (1 / n);
  }
  const totalInt = cum[n] || 1;
  return { n, invI, cum, totalInt };
};

const FLIP_PROFILE = buildAngularFlipProfile(240);

/**
 * Evaluates normalized flip angle theta(u) in [0, 2*PI] and angular speed omega(u)
 * using conservation of angular momentum L = I(u) * omega(u) = const.
 */
export const sampleFlipRotation = (u, flipDir = 0, flightSec = 0.88) => {
  if (!flipDir) return { angle: 0, omega: 0, tuck: 0 };
  const cu = Math.max(0, Math.min(1, u));
  const scaled = cu * FLIP_PROFILE.n;
  const i0 = Math.floor(scaled);
  const i1 = Math.min(FLIP_PROFILE.n, i0 + 1);
  const frac = scaled - i0;
  const cumVal = FLIP_PROFILE.cum[i0] + (FLIP_PROFILE.cum[i1] - FLIP_PROFILE.cum[i0]) * frac;
  const invIVal = FLIP_PROFILE.invI[i0] + (FLIP_PROFILE.invI[i1] - FLIP_PROFILE.invI[i0]) * frac;
  const target = flipDir * Math.PI * 2;
  const angle = (cumVal / FLIP_PROFILE.totalInt) * target;
  const omega = ((invIVal / FLIP_PROFILE.totalInt) * target) / Math.max(0.05, flightSec);
  const tuck = Math.pow(Math.sin(cu * Math.PI), 1.35);
  return { angle, omega, tuck };
};

/**
 * Evaluates critically-ish damped landing spring (zeta ~ 0.82) for u in [0, 1].
 * Returns negative hip drop (meters <= 0) decaying smoothly to 0 with no explosion.
 */
export const sampleLandingSpring = (u, impactSpeed = 3.28) => {
  const cu = Math.max(0, Math.min(1, u));
  const zeta = 0.82;
  const wn = 19.0; // natural rad/s for crisp 0.24s settle
  const wd = wn * Math.sqrt(1 - zeta * zeta);
  const t = cu * 0.26;
  const amp = Math.min(0.18, impactSpeed * 0.036);
  const raw = -amp * Math.exp(-zeta * wn * t) * Math.sin(wd * t * 1.45 + 0.28);
  const fade = 1 - Math.pow(cu, 3);
  return Math.min(0, raw * fade * (1 - 0.1 * Math.cos(t * wd)));
};

/**
 * Evaluates full 4-phase stunt kinematics at elapsed real time `elapsedSec`.
 * Guarantees: finite values, ground-floor safety in flight, exact upright flip landing.
 */
export const evaluateStuntFrame = (stuntId = "jump", elapsedSec = 0, preset = "realistic") => {
  const m = computeStuntMetrics(stuntId, preset);
  const tRaw = Math.max(0, Math.min(m.rawTotalSec, (Number(elapsedSec) || 0) * m.timeScale));
  const t1 = m.anticipationSec;
  const t2 = t1 + m.takeoffSec;
  const t3 = t2 + m.flightSec;

  const progress = Math.max(0, Math.min(1, tRaw / m.rawTotalSec));
  const done = tRaw >= m.rawTotalSec - 1e-6;

  if (tRaw < t1) {
    // Phase 1: Anticipation / Crouch (load hips & knees, lean opposite flip dir)
    const u = tRaw / t1;
    const ease = Math.sin(u * Math.PI * 0.5);
    const crouchDepth = stuntId === "spin_360" ? 0.08 : stuntId === "jump" ? 0.14 : 0.18;
    return {
      phase: "anticipation",
      progress,
      done: false,
      hipsY: (-crouchDepth * ease) || 0,
      pitchX: (-m.flipDir * 0.24 * ease) || 0,
      yawY: 0,
      kneeBend: (stuntId === "spin_360" ? 0.35 : 0.78) * ease,
      armDrive: -0.65 * ease,
      tuck: 0,
      omega: 0,
    };
  }

  if (tRaw < t2) {
    // Phase 2: Takeoff Impulse (rapid knee extension, arms whip upward)
    const u = (tRaw - t1) / m.takeoffSec;
    const ease = u * u * (3 - 2 * u);
    const crouchDepth = stuntId === "spin_360" ? 0.08 : stuntId === "jump" ? 0.14 : 0.18;
    return {
      phase: "takeoff",
      progress,
      done: false,
      hipsY: -crouchDepth * (1 - ease),
      pitchX: -m.flipDir * 0.24 * (1 - ease),
      yawY: 0,
      kneeBend: (stuntId === "spin_360" ? 0.35 : 0.78) * (1 - ease),
      armDrive: -0.65 + 1.85 * ease,
      tuck: 0,
      omega: 0,
    };
  }

  if (tRaw < t3) {
    // Phase 3: Airborne Ballistic Trajectory y(t) = v0*t - 0.5*g*t^2
    const tf = tRaw - t2;
    const u = tf / m.flightSec;
    const y = Math.max(0, m.v0 * tf - 0.5 * m.g * tf * tf);
    const flip = sampleFlipRotation(u, m.flipDir, m.flightSec);
    // Smooth ease-in-out yaw pirouette for spin_360
    const spinEase = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    const yawY = m.spinRad * spinEase;
    return {
      phase: "airborne",
      progress,
      done: false,
      hipsY: y,
      pitchX: flip.angle,
      yawY,
      kneeBend: m.flipDir ? 0.15 + 1.38 * flip.tuck : 0.18 * Math.sin(u * Math.PI),
      armDrive: m.flipDir ? 1.2 * (1 - flip.tuck * 0.85) : 0.75 * Math.sin(u * Math.PI),
      tuck: flip.tuck,
      omega: flip.omega,
    };
  }

  // Phase 4: Landing Impact & Damped Spring Settle
  const u = Math.min(1, (tRaw - t3) / m.landingSec);
  const hipDrop = done ? 0 : sampleLandingSpring(u, m.v0);
  const kneeAbsorb = done ? 0 : Math.min(0.65, Math.abs(hipDrop) * 4.4);
  const balanceFlare = done ? 0 : Math.sin(u * Math.PI) * 0.55;
  return {
    phase: done ? "settled" : "landing",
    progress,
    done,
    hipsY: done ? 0 : Math.min(0, hipDrop),
    pitchX: m.flipDir * Math.PI * 2, // exact upright mod 2*PI
    yawY: m.spinRad,
    kneeBend: kneeAbsorb,
    armDrive: balanceFlare,
    tuck: 0,
    omega: 0,
  };
};

export const EMOTE_PHYSICS_JS = `
const createEmotePhysics = () => {
  const G = ${GRAVITY_MPS2};
  const SPECS = ${JSON.stringify(STUNT_SPECS)};
  const N = 240;
  const invI = new Array(N + 1);
  const cum = new Array(N + 1);
  cum[0] = 0;
  for (let i = 0; i <= N; i += 1) {
    const u = i / N;
    const tuck = Math.pow(Math.sin(u * Math.PI), 1.35);
    invI[i] = 1 / (1.0 - 0.64 * tuck);
    if (i > 0) cum[i] = cum[i - 1] + 0.5 * (invI[i - 1] + invI[i]) * (1 / N);
  }
  const totalInt = cum[N] || 1;

  const getMetrics = (id, preset) => {
    const spec = SPECS[id] || SPECS.jump;
    const v0 = Math.sqrt(2 * G * spec.peakHeight);
    const flightSec = (2 * v0) / G;
    const timeScale = preset === "anime_snappy" ? 1.28 : 1.0;
    const rawTotalSec = spec.anticipationSec + spec.takeoffSec + flightSec + spec.landingSec;
    return { spec, v0, flightSec, timeScale, rawTotalSec, durationSec: rawTotalSec / timeScale };
  };

  const sampleFlip = (u, flipDir, flightSec) => {
    if (!flipDir) return { angle: 0, tuck: 0 };
    const cu = Math.max(0, Math.min(1, u));
    const s = cu * N;
    const i0 = Math.floor(s);
    const i1 = Math.min(N, i0 + 1);
    const f = s - i0;
    const c = cum[i0] + (cum[i1] - cum[i0]) * f;
    return {
      angle: (c / totalInt) * flipDir * Math.PI * 2,
      tuck: Math.pow(Math.sin(cu * Math.PI), 1.35),
    };
  };

  const sampleSpring = (u, v0) => {
    const cu = Math.max(0, Math.min(1, u));
    const zeta = 0.82;
    const wn = 19.0;
    const wd = wn * Math.sqrt(1 - zeta * zeta);
    const t = cu * 0.26;
    const amp = Math.min(0.18, v0 * 0.036);
    const raw = -amp * Math.exp(-zeta * wn * t) * Math.sin(wd * t * 1.45 + 0.28);
    return Math.min(0, raw * (1 - Math.pow(cu, 3)) * (1 - 0.1 * Math.cos(t * wd)));
  };

  const evaluate = (id, elapsedSec, preset) => {
    const m = getMetrics(id, preset);
    const sp = m.spec;
    const tRaw = Math.max(0, Math.min(m.rawTotalSec, (Number(elapsedSec) || 0) * m.timeScale));
    const t1 = sp.anticipationSec;
    const t2 = t1 + sp.takeoffSec;
    const t3 = t2 + m.flightSec;
    const done = tRaw >= m.rawTotalSec - 1e-6;
    const crouchDepth = id === "spin_360" ? 0.08 : id === "jump" ? 0.14 : 0.18;
    const crouchKnee = id === "spin_360" ? 0.35 : 0.78;

    if (tRaw < t1) {
      const ease = Math.sin((tRaw / t1) * Math.PI * 0.5);
      return { phase: "anticipation", done: false, hipsY: (-crouchDepth * ease) || 0, pitchX: (-sp.flipDir * 0.24 * ease) || 0, yawY: 0, kneeBend: crouchKnee * ease, armDrive: -0.65 * ease, tuck: 0 };
    }
    if (tRaw < t2) {
      const u = (tRaw - t1) / sp.takeoffSec;
      const ease = u * u * (3 - 2 * u);
      return { phase: "takeoff", done: false, hipsY: -crouchDepth * (1 - ease), pitchX: -sp.flipDir * 0.24 * (1 - ease), yawY: 0, kneeBend: crouchKnee * (1 - ease), armDrive: -0.65 + 1.85 * ease, tuck: 0 };
    }
    if (tRaw < t3) {
      const tf = tRaw - t2;
      const u = tf / m.flightSec;
      const y = Math.max(0, m.v0 * tf - 0.5 * G * tf * tf);
      const flip = sampleFlip(u, sp.flipDir, m.flightSec);
      const spinEase = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      return {
        phase: "airborne", done: false, hipsY: y, pitchX: flip.angle, yawY: sp.spinRad * spinEase,
        kneeBend: sp.flipDir ? 0.15 + 1.38 * flip.tuck : 0.18 * Math.sin(u * Math.PI),
        armDrive: sp.flipDir ? 1.2 * (1 - flip.tuck * 0.85) : 0.75 * Math.sin(u * Math.PI),
        tuck: flip.tuck,
      };
    }
    const u = Math.min(1, (tRaw - t3) / sp.landingSec);
    const hipDrop = done ? 0 : sampleSpring(u, m.v0);
    return {
      phase: done ? "settled" : "landing", done, hipsY: done ? 0 : Math.min(0, hipDrop),
      pitchX: sp.flipDir * Math.PI * 2, yawY: sp.spinRad,
      kneeBend: done ? 0 : Math.min(0.65, Math.abs(hipDrop) * 4.4),
      armDrive: done ? 0 : Math.sin(u * Math.PI) * 0.55, tuck: 0,
    };
  };

  return { getMetrics, evaluate, has: (id) => Boolean(SPECS[id]) };
};
`;
