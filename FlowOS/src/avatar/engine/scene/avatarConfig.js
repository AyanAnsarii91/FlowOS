/**
 * Single tunable configuration for FlowOS 3D VRM Avatar, lip-sync, stage grounding,
 * confident posture, and dynamic prosody-driven gestures.
 */
export const AVATAR_CONFIG = {
  mouthCaps: {
    aa: 0.64,
    oh: 0.62,
    ou: 0.54,
    ih: 0.54,
    ee: 0.58,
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
    upperArmZ: 1.18, // clears black skirt cleanly while staying relaxed (not A-pose)
    upperArmX: -0.06, // slight forward bias keeps forearms visible in front of skirt
    shoulderZ: 0.025,
    chinLift: -0.025,
    lowerArmY: 0.18,
    lowerArmZ: 0.12,
  },
  blendRate: 5.2, // exp damping lambda (~0.35-0.55s silky transitions, zero snap)
  gesture: {
    baseEnergy: 1.0,
    accentCooldownSec: 1.25,
    minPeakDelta: 0.18,
  },
};

export const AVATAR_CONFIG_JS = `const AVATAR_CONFIG = ${JSON.stringify(AVATAR_CONFIG)};`;
