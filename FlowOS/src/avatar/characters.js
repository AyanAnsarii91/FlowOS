/**
 * Character Companion registry for FlowOS 3D Avatar.
 * Add future VRM companions here and they automatically appear in Settings.
 */
export const DEFAULT_CHARACTER_ID = "megumi";

export const CHARACTERS = [
  {
    id: "megumi",
    name: "Megumi",
    subtitle: "Default AI Companion",
    vrmSource: require("../../assets/avatar/megumi.vrm"),
    voice: "en-IN-NeerjaNeural",
    accentColor: "#38bdf8",
    active: true,
  },
];

/**
 * Returns the registered character matching `id`, falling back to CHARACTERS[0].
 */
export const getCharacterById = (id) => {
  if (!id) return CHARACTERS[0];
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
};
