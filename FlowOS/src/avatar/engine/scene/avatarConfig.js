/**
 * Single tunable configuration for FlowOS 3D VRM Avatar, lip-sync, stage grounding,
 * confident posture, and dynamic prosody-driven gestures.
 */
export const AVATAR_CONFIG = {
  mouthCaps: {
    aa: 0.90,
    oh: 0.78,
    ou: 0.62,
    ih: 0.64,
    ee: 0.70,
  },
  anticipationMs: 32,
  driftSnapMs: 100,
  driftSlewRate: 10.0,
  envelopeHz: 35,
  eyeSafeEmotionCap: {
    speakingSmile: 0.14,
    idleWarmth: 0.06,
  },
  stage: {
    floorRadius: 2.35,
    floorOpacity: 0.96,
    shadowRadiusX: 0.44,
    shadowRadiusZ: 0.34,
    shadowOpacity: 0.56,
    bounceIntensity: 0.48,
  },
  stance: {
    upperArmZ: 1.12, // confident grounded posture (less drooping than 1.24)
    shoulderZ: 0.03,
    chinLift: -0.025,
    lowerArmY: 0.24,
    lowerArmZ: 0.14,
  },
  gesture: {
    baseEnergy: 1.0,
    accentCooldownSec: 1.25,
    minPeakDelta: 0.18,
  },
};

export const AVATAR_CONFIG_JS = `const AVATAR_CONFIG = ${JSON.stringify(AVATAR_CONFIG)};`;
