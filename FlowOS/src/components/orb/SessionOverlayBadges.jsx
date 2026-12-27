import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check, Film, X, Zap } from "lucide-react-native";
import { useAppTheme } from "../../store/useThemeStore";

const formatShort = (s) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

const describePending = (pending) => {
  if (!pending) return null;
  switch (pending.type) {
    case "FILE_DELETE":
      return { title: "Delete file?", detail: pending.path || "Selected item" };
    case "FILE_OVERWRITE":
      return { title: "Overwrite existing file?", detail: pending.path || "Selected item" };
    case "IG_PUBLISH":
      return {
        title: `Publish Instagram ${pending.mode === "reel" ? "Reel" : "Post"}?`,
        detail: [pending.caption, pending.location ? `@ ${pending.location}` : ""].filter(Boolean).join(" · ") || "Ready to share",
      };
    case "IG_STORY_REPLY":
      return {
        title: `Reply to ${pending.handle || "story"}?`,
        detail: pending.replyText || "",
      };
    case "WHATSAPP_DRAFT":
      return {
        title: `Send WhatsApp draft${pending.contact ? ` to ${pending.contact}` : ""}?`,
        detail: pending.message || "",
      };
    case "APP_INSTALLED":
      return {
        title: `${pending.appName || "App"} installed`,
        detail: "Open now?",
      };
    default:
      return { title: pending.type, detail: "" };
  }
};

/**
 * Light Cyan Glassmorphism HUD badges (no chat screen):
 * - Session remaining bar
 * - Active action step pill with quick Stop
 * - Reel watch status chip (optional reelWatchState)
 * - Confirm / Cancel card for pendingAction (FILE_DELETE, IG_PUBLISH, IG_STORY_REPLY, etc.)
 */
export default function SessionOverlayBadges({
  isActive,
  sessionDuration = 1800,
  timeRemaining = 0,
  ephemeralAction = null,
  reelWatchState = null,
  pendingAction = null,
  onConfirmPending,
  onDismissPending,
  onStopAction,
}) {
  const { theme } = useAppTheme();
  const ratio = sessionDuration > 0 ? Math.max(0, Math.min(1, timeRemaining / sessionDuration)) : 0;
  const pendingMeta = describePending(pendingAction);

  return (
    <View style={styles.wrap}>
      {isActive ? (
        <View style={styles.progressWrap}>
          <View style={[styles.track, { backgroundColor: theme.surfaceSoft }]}>
            <View style={[styles.fill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: theme.accent }]} />
          </View>
          <Text style={[styles.leftLabel, { color: theme.textSecondary }]}>{formatShort(timeRemaining)} left</Text>
        </View>
      ) : null}

      {ephemeralAction ? (
        <View style={[styles.pill, { backgroundColor: theme.surfaceStrong, borderColor: theme.borderStrong }]}>
          <Zap size={12} color={theme.accent} />
          <Text style={[styles.pillText, { color: theme.textSecondary }]} numberOfLines={1}>
            {ephemeralAction}
          </Text>
          {onStopAction ? (
            <Pressable onPress={onStopAction} hitSlop={8} style={[styles.stopDot, { backgroundColor: theme.dangerSoft }]}>
              <X size={11} color={theme.dangerText} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {reelWatchState?.active ? (
        <View style={[styles.pill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Film size={12} color={theme.accent} />
          <Text style={[styles.pillText, { color: theme.textSecondary }]}>
            Reels · {reelWatchState.reelCount || 0}{reelWatchState.autoBackOnEnd ? " · auto-back" : ""}
          </Text>
        </View>
      ) : null}

      {pendingMeta ? (
        <View style={[styles.confirmCard, { backgroundColor: theme.surfaceStrong, borderColor: theme.borderStrong }]}>
          <View style={styles.confirmCopy}>
            <Text style={[styles.confirmTitle, { color: theme.text }]} numberOfLines={1}>
              {pendingMeta.title}
            </Text>
            {pendingMeta.detail ? (
              <Text style={[styles.confirmDetail, { color: theme.textSecondary }]} numberOfLines={2}>
                {pendingMeta.detail}
              </Text>
            ) : null}
          </View>
          <View style={styles.confirmBtns}>
            {onConfirmPending ? (
              <Pressable
                onPress={onConfirmPending}
                style={[styles.actionBtn, { backgroundColor: theme.accent }]}
              >
                <Check size={13} color={theme.accentText} strokeWidth={2.5} />
                <Text style={[styles.actionBtnText, { color: theme.accentText }]}>Confirm</Text>
              </Pressable>
            ) : null}
            {onDismissPending ? (
              <Pressable
                onPress={onDismissPending}
                style={[styles.actionBtn, { backgroundColor: theme.dangerSoft, borderWidth: 1, borderColor: theme.dangerBorder }]}
              >
                <X size={13} color={theme.dangerText} />
                <Text style={[styles.actionBtnText, { color: theme.dangerText }]}>Cancel</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 7, width: "100%", marginTop: 4 },
  progressWrap: { flexDirection: "row", alignItems: "center", gap: 8, width: "68%", maxWidth: 240 },
  track: { flex: 1, height: 4, borderRadius: 999, overflow: "hidden" },
  fill: { height: 4, borderRadius: 999 },
  leftLabel: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1, maxWidth: "88%" },
  pillText: { fontSize: 11, fontWeight: "700" },
  stopDot: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center", marginLeft: 2 },
  confirmCard: { width: "88%", maxWidth: 330, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  confirmCopy: { gap: 2 },
  confirmTitle: { fontSize: 13, fontWeight: "700" },
  confirmDetail: { fontSize: 11, fontWeight: "500" },
  confirmBtns: { flexDirection: "row", gap: 8 },
  actionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 7, borderRadius: 10 },
  actionBtnText: { fontSize: 12, fontWeight: "700" },
});
