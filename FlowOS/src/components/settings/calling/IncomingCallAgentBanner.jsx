import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PhoneCall, PhoneOff, UserCheck } from "lucide-react-native";

import { useAppTheme } from "../../../store/useThemeStore";
import {
  getCallAgentState,
  subscribeCallAgentState,
} from "../../../services/calling/callAgentStateMachine";
import {
  attendIncomingFromBanner,
  endAgentCallFromBanner,
  takeoverOrDismissCallBanner,
} from "../../../services/calling/callAgentRuntime";

/**
 * Compact global Ask-First / Live AI Call banner mounted above tabs.
 * Shows only while a call is INCOMING_ASKING, ATTENDING_CALL, OUTBOUND_DIALING, or CONVERSING.
 */
export default function IncomingCallAgentBanner() {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [callState, setCallState] = useState(() => getCallAgentState());

  useEffect(() => subscribeCallAgentState(setCallState), []);

  if (!callState?.phase || callState.phase === "IDLE") return null;

  const isAsking = callState.phase === "INCOMING_ASKING";
  const lastLine = Array.isArray(callState.transcript) && callState.transcript.length > 0
    ? callState.transcript[callState.transcript.length - 1]?.text || ""
    : "";

  return (
    <View style={[styles.wrap, { top: Math.max(insets.top, 18) + 8 }]}>
      <View style={[styles.card, { backgroundColor: theme.surfaceStrong, borderColor: theme.accent }]}>
        <View style={styles.row}>
          <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
            <PhoneCall size={16} color={theme.accent} />
          </View>
          <View style={styles.copy}>
            <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
              {isAsking ? `Incoming: ${callState.callerName || "Caller"}` : `AI Call · ${callState.callerName || "Active"}`}
            </Text>
            <Text style={[styles.sub, { color: theme.textMuted }]} numberOfLines={2}>
              {isAsking
                ? "Let FlowOS answer and take a message?"
                : (lastLine || callState.goal || "Speaking naturally on speakerphone…")}
            </Text>
          </View>
        </View>

        <View style={styles.actions}>
          {isAsking ? (
            <>
              <Pressable
                onPress={() => attendIncomingFromBanner().catch(() => {})}
                style={[styles.btn, { backgroundColor: theme.accent }]}
              >
                <PhoneCall size={13} color={theme.accentText} />
                <Text style={[styles.btnText, { color: theme.accentText }]}>Let FlowOS Attend</Text>
              </Pressable>
              <Pressable
                onPress={() => takeoverOrDismissCallBanner().catch(() => {})}
                style={[styles.btn, { backgroundColor: theme.surfaceSoft, borderWidth: 1, borderColor: theme.border }]}
              >
                <UserCheck size={13} color={theme.text} />
                <Text style={[styles.btnText, { color: theme.text }]}>I&apos;ll Answer</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable
                onPress={() => takeoverOrDismissCallBanner().catch(() => {})}
                style={[styles.btn, { backgroundColor: theme.surfaceSoft, borderWidth: 1, borderColor: theme.border }]}
              >
                <UserCheck size={13} color={theme.text} />
                <Text style={[styles.btnText, { color: theme.text }]}>Take Over</Text>
              </Pressable>
              <Pressable
                onPress={() => endAgentCallFromBanner().catch(() => {})}
                style={[styles.btn, { backgroundColor: theme.dangerSoft, borderWidth: 1, borderColor: theme.dangerBorder }]}
              >
                <PhoneOff size={13} color={theme.dangerText} />
                <Text style={[styles.btnText, { color: theme.dangerText }]}>End</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 14, right: 14, zIndex: 90, alignItems: "center" },
  card: { width: "100%", maxWidth: 420, borderRadius: 18, borderWidth: 1.2, padding: 12, gap: 10, elevation: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  badge: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1 },
  title: { fontSize: 14, fontWeight: "700" },
  sub: { fontSize: 12, marginTop: 2 },
  actions: { flexDirection: "row", gap: 8 },
  btn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 9, borderRadius: 12 },
  btnText: { fontSize: 12, fontWeight: "700" },
});
