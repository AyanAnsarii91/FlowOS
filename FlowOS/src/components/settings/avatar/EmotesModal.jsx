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
import EmoteSvgIcon from "../../../avatar/icons/EmoteSvgIcon";

export default function EmotesModal({ visible, onClose, onPlayEmote, onEnableAvatar }) {
  const { theme } = useAppTheme();
  const avatarEnabled = useSessionStore((s) => Boolean(s.avatarEnabled));
  const avatarPrefs = useSessionStore((s) => s.avatarPrefs) || {};
  const toggleFavoriteEmote = useSessionStore((s) => s.toggleFavoriteEmote);
  const favorites = Array.isArray(avatarPrefs.favoriteEmotes) ? avatarPrefs.favoriteEmotes : [];

  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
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
      <View style={styles.backdrop} pointerEvents="box-none">
        {/* Transparent tap-above-tray area keeps Megumi 100% clear with zero dark wash */}
        <Pressable style={styles.dismissArea} onPress={onClose} accessibilityLabel="Dismiss emotes" />

        <View style={[styles.sheet, { backgroundColor: "rgba(11, 18, 28, 0.97)", borderColor: theme.borderStrong }]}>
          <View style={[styles.grabber, { backgroundColor: theme.borderStrong }]} />

          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Sparkles size={15} color={theme.accent} />
              <Text style={[styles.title, { color: "#f1f5f9" }]}>Emotes</Text>
              <Text style={[styles.countText, { color: "#94a3b8" }]}>· {items.length}</Text>
            </View>
            <View style={styles.headerRight}>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync();
                  setSearchOpen((prev) => {
                    if (prev) setQuery("");
                    return !prev;
                  });
                }}
                style={[styles.iconBtn, { backgroundColor: searchOpen ? theme.accentSoft : theme.surface, borderColor: searchOpen ? theme.accent : theme.border }]}
                accessibilityLabel="Toggle emote search"
              >
                <Search size={14} color={searchOpen ? theme.accent : "#cbd5e1"} />
              </Pressable>
              <Pressable
                onPress={onClose}
                style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
                accessibilityLabel="Close emotes"
              >
                <X size={14} color="#cbd5e1" />
              </Pressable>
            </View>
          </View>

          {!avatarEnabled ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>Turn on Avatar 3D to preview live.</Text>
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

          {searchOpen ? (
            <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Search size={13} color={theme.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search wink, backflip, salute…"
                placeholderTextColor={theme.textMuted}
                style={[styles.searchInput, { color: "#f1f5f9" }]}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
              />
              {query ? (
                <Pressable onPress={() => setQuery("")} hitSlop={8}>
                  <X size={13} color={theme.textMuted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Fixed-height horizontal wrapper prevents Android Yoga vertical pill stretching */}
          <View style={styles.chipBarWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipScroll}
              contentContainerStyle={styles.chipRow}
            >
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
                        backgroundColor: active ? theme.accent : "rgba(30, 41, 59, 0.85)",
                        borderColor: active ? theme.accent : "rgba(148, 163, 184, 0.24)",
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? theme.accentText : "#e2e8f0" }]}>
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <ScrollView style={styles.gridScroll} contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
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
                      backgroundColor: isLast ? "rgba(56, 189, 248, 0.16)" : "rgba(22, 27, 34, 0.92)",
                      borderColor: isLast ? theme.accent : "rgba(148, 163, 184, 0.18)",
                      opacity: !avatarEnabled ? 0.55 : pressed ? 0.76 : 1,
                    },
                  ]}
                >
                  <View style={styles.tileTop}>
                    {item.physics ? (
                      <Zap size={10} color="#f59e0b" />
                    ) : (
                      <View style={styles.badgeSpacer} />
                    )}
                    <Pressable
                      onPress={() => {
                        Haptics.selectionAsync();
                        toggleFavoriteEmote(item.id);
                      }}
                      hitSlop={6}
                    >
                      <Star
                        size={11}
                        color={isFav ? "#f59e0b" : "#64748b"}
                        fill={isFav ? "#f59e0b" : "transparent"}
                      />
                    </Pressable>
                  </View>
                  <View style={styles.emoji}>
                    <EmoteSvgIcon id={item.id} size={24} active={isLast} />
                  </View>
                  <Text style={styles.tileLabel} numberOfLines={1}>
                    {item.label}
                  </Text>
                  {isLast ? (
                    <Text style={[styles.tileDur, { color: theme.accent }]}>
                      {(item.durationMs / 1000).toFixed(1)}s
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
            {items.length === 0 ? (
              <Text style={styles.empty}>No matching emotes.</Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  dismissArea: {
    flex: 1,
    backgroundColor: "transparent",
  },
  sheet: {
    maxHeight: "42%",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    paddingTop: 7,
    paddingBottom: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 16,
  },
  grabber: { width: 34, height: 3.5, borderRadius: 2, alignSelf: "center", marginBottom: 7 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    marginBottom: 6,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 7 },
  title: { fontSize: 15, fontWeight: "700" },
  countText: { fontSize: 12, fontWeight: "600" },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginHorizontal: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.4)",
    backgroundColor: "rgba(245, 158, 11, 0.14)",
    marginBottom: 6,
  },
  bannerText: { flex: 1, color: "#fde68a", fontSize: 11, fontWeight: "600" },
  enableBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  enableText: { fontSize: 11, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginHorizontal: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 6,
  },
  searchInput: { flex: 1, fontSize: 12, paddingVertical: 0 },
  chipBarWrap: {
    height: 44,
    flexGrow: 0,
    flexShrink: 0,
    justifyContent: "center",
    marginBottom: 4,
  },
  chipScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  chipRow: {
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  chip: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    flexGrow: 0,
    flexShrink: 0,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { fontSize: 12, fontWeight: "700", lineHeight: 15 },
  gridScroll: {
    flexGrow: 1,
    flexShrink: 1,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    gap: 7,
    paddingBottom: 10,
  },
  tile: {
    width: "23.2%",
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  tileTop: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 1,
  },
  badgeSpacer: { width: 10, height: 10 },
  emoji: { fontSize: 20, marginVertical: 1 },
  tileLabel: { color: "#e2e8f0", fontSize: 10, fontWeight: "700", textAlign: "center" },
  tileDur: { fontSize: 9, fontWeight: "700", marginTop: 1, fontVariant: ["tabular-nums"] },
  empty: { width: "100%", textAlign: "center", paddingVertical: 18, color: "#94a3b8", fontSize: 12 },
});
