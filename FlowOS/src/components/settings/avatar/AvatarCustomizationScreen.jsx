import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, ExternalLink, Sparkles, Zap } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useSessionStore } from "../../../store/useSessionStore";
import { useResponsive } from "../../../utils/responsive";
import { getEmoteById } from "../../../avatar/emotes/emoteCatalog";
import { dispatchAvatarEmote, pushAvatarPrefs } from "../../../avatar/bridge/emoteDispatcher";
import EmoteSvgIcon from "../../../avatar/icons/EmoteSvgIcon";
import EmotesModal from "./EmotesModal";

const FLIRTY_OPTS = [
  { key: "off", label: "Off" },
  { key: "subtle", label: "Subtle" },
  { key: "playful", label: "Playful" },
];
const IDLE_OPTS = [
  { key: "calm", label: "Calm" },
  { key: "alive", label: "Alive" },
  { key: "energetic", label: "Energetic" },
];
const PHYSICS_OPTS = [
  { key: "realistic", label: "Realistic 9.81 m/s²" },
  { key: "anime_snappy", label: "Snappy Anime" },
];
const SPEED_OPTS = [0.8, 1.0, 1.2];

export default function AvatarCustomizationScreen({ onBack, onOpenAvatar }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const avatarEnabled = useSessionStore((s) => Boolean(s.avatarEnabled));
  const setFeatureFlag = useSessionStore((s) => s.setFeatureFlag);
  const avatarPrefs = useSessionStore((s) => s.avatarPrefs) || {};
  const setAvatarPrefs = useSessionStore((s) => s.setAvatarPrefs);

  const [modalOpen, setModalOpen] = useState(false);

  const flirtyLevel = avatarPrefs.flirtyLevel || "subtle";
  const idleEnergy = avatarPrefs.idleEnergy || "alive";
  const autoEmoteOnReply = avatarPrefs.autoEmoteOnReply !== false;
  const physicsPreset = avatarPrefs.physicsPreset || "realistic";
  const emoteSpeed = Number(avatarPrefs.emoteSpeed) || 1.0;
  const favorites = Array.isArray(avatarPrefs.favoriteEmotes) ? avatarPrefs.favoriteEmotes : [];

  const updatePrefs = (patch) => {
    Haptics.selectionAsync();
    const next = { ...avatarPrefs, ...patch };
    setAvatarPrefs(patch);
    pushAvatarPrefs(next);
  };

  const handleToggleAvatar = (val) => {
    Haptics.selectionAsync();
    setFeatureFlag("avatarEnabled", val);
  };

  const handlePlayFavorite = (id) => {
    if (!avatarEnabled) {
      setModalOpen(true);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dispatchAvatarEmote(id, { physicsPreset, speed: emoteSpeed });
    onOpenAvatar?.();
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <ScrollView
        contentContainerStyle={[
          styles.inner,
          {
            paddingTop: Math.max(insets.top, 28) + 14,
            paddingBottom: Math.max(insets.bottom, 12) + 96,
            paddingHorizontal: horizontalPadding,
            maxWidth: contentMaxWidth,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable
            onPress={onBack}
            style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <ArrowLeft size={18} color={theme.text} />
          </Pressable>
          <Text style={[styles.title, { color: theme.text }]}>Avatar Customization</Text>
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
          <View style={styles.row}>
            <View style={styles.flexOne}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Avatar 3D WebView</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                {avatarEnabled ? "Active · 3D VRM ready for emotes & lip-sync" : "Parked (Lean Core) — saves ~180 MB RAM"}
              </Text>
            </View>
            <Switch
              value={avatarEnabled}
              onValueChange={handleToggleAvatar}
              trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
              thumbColor="#ffffff"
            />
          </View>
          {avatarEnabled && onOpenAvatar ? (
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                onOpenAvatar();
              }}
              style={[styles.linkBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
            >
              <ExternalLink size={14} color={theme.accent} />
              <Text style={[styles.linkText, { color: theme.accent }]}>Open Avatar View</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>FLIRTY / PLAYFUL VIBE</Text>
        <View style={[styles.card, styles.segRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {FLIRTY_OPTS.map((opt) => {
            const active = flirtyLevel === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => updatePrefs({ flirtyLevel: opt.key })}
                style={[styles.segBtn, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
              >
                <Text style={[styles.segText, { color: active ? theme.accentText : theme.text }]}>{opt.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>IDLE MOVEMENT</Text>
        <View style={[styles.card, styles.segRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {IDLE_OPTS.map((opt) => {
            const active = idleEnergy === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => updatePrefs({ idleEnergy: opt.key })}
                style={[styles.segBtn, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
              >
                <Text style={[styles.segText, { color: active ? theme.accentText : theme.text }]}>{opt.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>REACTIONS & PHYSICS</Text>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 12 }]}>
          <View style={styles.row}>
            <View style={styles.flexOne}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Auto-Emote on Reply</Text>
              <Text style={[styles.rowSub, { color: theme.textMuted }]}>Subtle gestures during greetings & praise</Text>
            </View>
            <Switch
              value={autoEmoteOnReply}
              onValueChange={(v) => updatePrefs({ autoEmoteOnReply: v })}
              trackColor={{ false: theme.surfaceSoft, true: theme.accent }}
              thumbColor="#ffffff"
            />
          </View>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <View style={styles.segRow}>
            {PHYSICS_OPTS.map((opt) => {
              const active = physicsPreset === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => updatePrefs({ physicsPreset: opt.key })}
                  style={[styles.segBtn, styles.iconRow, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
                >
                  <Zap size={12} color={active ? theme.accentText : "#f59e0b"} />
                  <Text style={[styles.segText, { color: active ? theme.accentText : theme.text }]} numberOfLines={1}>{opt.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.segRow}>
            {SPEED_OPTS.map((spd) => {
              const active = Math.abs(emoteSpeed - spd) < 0.05;
              return (
                <Pressable
                  key={spd}
                  onPress={() => updatePrefs({ emoteSpeed: spd })}
                  style={[styles.segBtn, { backgroundColor: active ? theme.accent : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}
                >
                  <Text style={[styles.segText, { color: active ? theme.accentText : theme.text }]}>{spd.toFixed(1)}x</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>FAVORITE EMOTES</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.favRow}>
          {favorites.map((id) => {
            const em = getEmoteById(id);
            if (!em) return null;
            return (
              <Pressable
                key={id}
                onPress={() => handlePlayFavorite(id)}
                style={[styles.favChip, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <EmoteSvgIcon id={em.id} size={18} active />
                <Text style={[styles.favLabel, { color: theme.text }]}>{em.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Pressable
          onPress={() => {
            Haptics.selectionAsync();
            setModalOpen(true);
          }}
          style={[styles.browseBtn, { backgroundColor: theme.accent }]}
        >
          <Sparkles size={16} color={theme.accentText} />
          <Text style={[styles.browseText, { color: theme.accentText }]}>Browse All Emotes</Text>
        </Pressable>
      </ScrollView>

      <EmotesModal
        visible={modalOpen}
        onClose={() => setModalOpen(false)}
        onEnableAvatar={() => handleToggleAvatar(true)}
        onPlayEmote={(id, opts) => {
          dispatchAvatarEmote(id, opts);
          setModalOpen(false);
          onOpenAvatar?.();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: "100%", alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  backBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1.4, marginTop: 18, marginBottom: 8, marginLeft: 4 },
  card: { borderRadius: 18, borderWidth: 1, padding: 14 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  flexOne: { flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: "700" },
  rowSub: { fontSize: 12, marginTop: 2 },
  divider: { height: 1, width: "100%" },
  linkBtn: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  linkText: { fontSize: 13, fontWeight: "700" },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  iconRow: { flexDirection: "row", gap: 5 },
  segText: { fontSize: 12, fontWeight: "700" },
  favRow: { gap: 8, paddingVertical: 2 },
  favChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  favEmoji: { fontSize: 17 },
  favLabel: { fontSize: 12, fontWeight: "700" },
  browseBtn: {
    marginTop: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 16,
  },
  browseText: { fontSize: 14, fontWeight: "700" },
});
