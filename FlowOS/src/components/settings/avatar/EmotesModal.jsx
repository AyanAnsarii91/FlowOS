import { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { Search, Sparkles, Star, X, Zap } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import { useSessionStore } from "../../../store/useSessionStore";
import { EMOTE_CATEGORIES, filterEmotes } from "../../../avatar/emotes/emoteCatalog";
import { dispatchAvatarEmote } from "../../../avatar/bridge/emoteDispatcher";

export default function EmotesModal({ visible, onClose, onPlayEmote, onEnableAvatar }) {
  const { theme } = useAppTheme();
  const avatarEnabled = useSessionStore((s) => Boolean(s.avatarEnabled));
  const avatarPrefs = useSessionStore((s) => s.avatarPrefs) || {};
  const toggleFavoriteEmote = useSessionStore((s) => s.toggleFavoriteEmote);
  const favorites = Array.isArray(avatarPrefs.favoriteEmotes) ? avatarPrefs.favoriteEmotes : [];

  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [lastPlayed, setLastPlayed] = useState(null);

  const items = useMemo(() => filterEmotes({ category, query }), [category, query]);

  const handlePlay = (emote) => {
    if (!avatarEnabled) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setLastPlayed(emote.id);
    const opts = { physicsPreset: avatarPrefs.physicsPreset, speed: avatarPrefs.emoteSpeed };
    if (typeof onPlayEmote === "function") onPlayEmote(emote.id, opts);
    else dispatchAvatarEmote(emote.id, opts);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: theme.bg, borderColor: theme.borderStrong }]}>
          <View style={[styles.grabber, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Sparkles size={18} color={theme.accent} />
              <Text style={[styles.title, { color: theme.text }]}>Avatar Emotes</Text>
              <View style={[styles.countBadge, { backgroundColor: theme.surfaceSoft }]}>
                <Text style={[styles.countText, { color: theme.textMuted }]}>{items.length}</Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              accessibilityLabel="Close emotes"
            >
              <X size={16} color={theme.text} />
            </Pressable>
          </View>

          {!avatarEnabled ? (
            <View style={[styles.banner, { backgroundColor: "rgba(245, 158, 11, 0.14)", borderColor: "rgba(245, 158, 11, 0.38)" }]}>
              <Text style={[styles.bannerText, { color: theme.text }]}>
                Turn on Avatar 3D to preview emotes live.
              </Text>
              {onEnableAvatar ? (
                <Pressable
                  onPress={() => {
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    onEnableAvatar();
                  }}
                  style={[styles.enableBtn, { backgroundColor: theme.accent }]}
                >
                  <Text style={[styles.enableText, { color: theme.accentText }]}>Enable</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Search size={15} color={theme.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search wink, backflip, salute…"
              placeholderTextColor={theme.textMuted}
              style={[styles.searchInput, { color: theme.text }]}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {query ? (
              <Pressable onPress={() => setQuery("")} hitSlop={8}>
                <X size={14} color={theme.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {EMOTE_CATEGORIES.map((c) => {
              const active = category === c.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setCategory(c.id);
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.accent : theme.surface,
                      borderColor: active ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: active ? theme.accentText : theme.text }]}>
                    {c.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
            {items.map((item) => {
              const isFav = favorites.includes(item.id);
              const isLast = lastPlayed === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => handlePlay(item)}
                  style={({ pressed }) => [
                    styles.tile,
                    {
                      backgroundColor: isLast ? theme.accentSoft : theme.surface,
                      borderColor: isLast ? theme.accent : theme.border,
                      opacity: !avatarEnabled ? 0.58 : pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <View style={styles.tileTop}>
                    {item.physics ? (
                      <View style={styles.physBadge}>
                        <Zap size={10} color="#f59e0b" />
                      </View>
                    ) : <View style={styles.badgeSpacer} />}
                    <Pressable
                      onPress={() => {
                        Haptics.selectionAsync();
                        toggleFavoriteEmote(item.id);
                      }}
                      hitSlop={8}
                    >
                      <Star
                        size={13}
                        color={isFav ? "#f59e0b" : theme.textMuted}
                        fill={isFav ? "#f59e0b" : "transparent"}
                      />
                    </Pressable>
                  </View>
                  <Text style={styles.emoji}>{item.emoji}</Text>
                  <Text style={[styles.tileLabel, { color: theme.text }]} numberOfLines={1}>
                    {item.label}
                  </Text>
                  <Text style={[styles.tileDur, { color: theme.textMuted }]}>
                    {(item.durationMs / 1000).toFixed(2)}s
                  </Text>
                </Pressable>
              );
            })}
            {items.length === 0 ? (
              <Text style={[styles.empty, { color: theme.textMuted }]}>No matching emotes.</Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2, 6, 12, 0.58)" },
  sheet: {
    height: "74%",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 22,
  },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 12 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 18, fontWeight: "700" },
  countBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  countText: { fontSize: 11, fontWeight: "700" },
  closeBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  bannerText: { flex: 1, fontSize: 12, fontWeight: "600" },
  enableBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999 },
  enableText: { fontSize: 12, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  chipRow: { gap: 8, paddingBottom: 10 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "700" },
  scroll: { flex: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 9, paddingBottom: 20 },
  tile: {
    width: "31.2%",
    borderRadius: 16,
    borderWidth: 1,
    padding: 9,
    alignItems: "center",
  },
  tileTop: { width: "100%", flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  physBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(245, 158, 11, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeSpacer: { width: 18, height: 18 },
  emoji: { fontSize: 26, marginVertical: 2 },
  tileLabel: { fontSize: 12, fontWeight: "700", marginTop: 2 },
  tileDur: { fontSize: 10, fontWeight: "600", marginTop: 1, fontVariant: ["tabular-nums"] },
  empty: { width: "100%", textAlign: "center", paddingVertical: 28, fontSize: 13 },
});
