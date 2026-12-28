import OfflineAiHub from "../offline/OfflineAiHub";

/** Thin wrapper routing to the sleek jargon-free OfflineAiHub multi-screen flow. */
export default function LocalAiSettingsScreen({ onBack }) {
  return <OfflineAiHub onBack={onBack} />;
}
