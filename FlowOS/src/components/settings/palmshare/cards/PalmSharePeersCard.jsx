import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { AlertTriangle, Camera, FileText, Image as ImageIcon, Link2, Smartphone, Unplug, X } from "lucide-react-native";
import { formatPalmShareBytes } from "../../../../services/palmshare/core/palmShareStore";

const formatEta = (sec) => {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  if (sec < 60) return `${Math.ceil(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.ceil(sec % 60);
  return `${m}m ${s}s`;
};

export default function PalmSharePeersCard({
  theme,
  peers,
  connectedPeer,
  incomingRequest,
  activeTransfer,
  warnings,
  onConnectPeer,
  onDisconnectPeer,
  onRespondConnection,
  onPickFile,
  onPickMedia,
  onGrabScreenshot,
  onCancelTransfer,
}) {
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.cardTitle, { color: theme.text }]}>Devices & Transfer</Text>

      {incomingRequest ? (
        <View style={[styles.handshakeBox, { backgroundColor: "rgba(56,189,248,0.12)", borderColor: "#38bdf8" }]}>
          <Text style={[styles.subTitle, { color: theme.text }]}>
            Incoming request: {incomingRequest.endpointName}
          </Text>
          {incomingRequest.authToken ? (
            <Text style={[styles.authDigits, { color: "#38bdf8" }]}>
              Verify code: {incomingRequest.authToken}
            </Text>
          ) : null}
          <View style={styles.rowGap}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                onRespondConnection(incomingRequest.endpointId, true);
              }}
              style={[styles.smallBtn, { backgroundColor: "#10b981", flex: 1 }]}
            >
              <Text style={styles.darkBtnText}>Accept</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                onRespondConnection(incomingRequest.endpointId, false);
              }}
              style={[styles.smallBtn, { backgroundColor: "#ef4444", flex: 1 }]}
            >
              <Text style={styles.lightBtnText}>Reject</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {connectedPeer ? (
        <View style={[styles.peerRow, { backgroundColor: "rgba(16,185,129,0.12)", borderColor: "#10b981" }]}>
          <Link2 size={16} color="#10b981" />
          <View style={styles.flexOne}>
            <Text style={[styles.peerName, { color: theme.text }]}>{connectedPeer.endpointName}</Text>
            <Text style={[styles.peerSub, { color: "#10b981" }]}>Connected offline</Text>
          </View>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync();
              onDisconnectPeer(connectedPeer.endpointId);
            }}
            style={[styles.pillBtn, { borderColor: "#ef4444", backgroundColor: "rgba(239,68,68,0.14)" }]}
          >
            <Unplug size={13} color="#ef4444" />
            <Text style={[styles.pillText, { color: "#ef4444" }]}>Disconnect</Text>
          </Pressable>
        </View>
      ) : null}

      {!connectedPeer && peers.length > 0 ? (
        <View style={styles.list}>
          {peers.map((peer) => (
            <View
              key={peer.endpointId}
              style={[styles.peerRow, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
            >
              <Smartphone size={16} color={theme.accent} />
              <Text style={[styles.peerName, styles.flexOne, { color: theme.text }]} numberOfLines={1}>
                {peer.endpointName}
              </Text>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync();
                  onConnectPeer(peer.endpointId);
                }}
                style={[styles.pillBtn, { backgroundColor: theme.accent, borderColor: theme.accent }]}
              >
                <Text style={[styles.pillText, { color: theme.accentText }]}>Connect</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {!connectedPeer && peers.length === 0 ? (
        <Text style={[styles.emptyText, { color: theme.textMuted }]}>
          Tap "Receive" on one phone and "Scan Nearby" on the other. No Wi-Fi router or internet needed.
        </Text>
      ) : null}

      <View style={styles.pickRow}>
        <Pressable
          disabled={!connectedPeer || Boolean(activeTransfer)}
          onPress={() => { Haptics.selectionAsync(); onPickFile(); }}
          style={[
            styles.pickBtn,
            { backgroundColor: theme.surfaceSoft, borderColor: theme.border, opacity: connectedPeer && !activeTransfer ? 1 : 0.45 },
          ]}
        >
          <FileText size={15} color={theme.accent} />
          <Text style={[styles.pickText, { color: theme.text }]}>Pick File</Text>
        </Pressable>
        <Pressable
          disabled={!connectedPeer || Boolean(activeTransfer)}
          onPress={() => { Haptics.selectionAsync(); onPickMedia(); }}
          style={[
            styles.pickBtn,
            { backgroundColor: theme.surfaceSoft, borderColor: theme.border, opacity: connectedPeer && !activeTransfer ? 1 : 0.45 },
          ]}
        >
          <ImageIcon size={15} color="#a78bfa" />
          <Text style={[styles.pickText, { color: theme.text }]}>Media</Text>
        </Pressable>
        <Pressable
          disabled={!connectedPeer || Boolean(activeTransfer)}
          onPress={() => { Haptics.selectionAsync(); onGrabScreenshot(); }}
          style={[
            styles.pickBtn,
            { backgroundColor: theme.surfaceSoft, borderColor: theme.border, opacity: connectedPeer && !activeTransfer ? 1 : 0.45 },
          ]}
        >
          <Camera size={15} color="#38bdf8" />
          <Text style={[styles.pickText, { color: theme.text }]}>Shot</Text>
        </Pressable>
      </View>

      {warnings?.length ? (
        <View style={[styles.warnBox, { backgroundColor: "rgba(245,158,11,0.12)", borderColor: "#f59e0b" }]}>
          <AlertTriangle size={14} color="#f59e0b" />
          <Text style={[styles.warnText, { color: "#fbbf24" }]}>{warnings[0]}</Text>
        </View>
      ) : null}

      {activeTransfer ? (
        <View style={[styles.progressBox, { backgroundColor: theme.surfaceSoft, borderColor: theme.borderStrong || theme.border }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.peerName, styles.flexOne, { color: theme.text }]} numberOfLines={1}>
              {activeTransfer.direction === "recv" ? "Receiving" : "Sending"} · {activeTransfer.fileName}
            </Text>
            <Pressable
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onCancelTransfer(); }}
              style={styles.cancelIconBtn}
            >
              <X size={15} color="#ef4444" />
            </Pressable>
          </View>
          <View style={[styles.track, { backgroundColor: theme.border }]}>
            <View
              style={[
                styles.fill,
                { width: `${Math.max(2, Math.min(100, activeTransfer.percent || 0))}%`, backgroundColor: "#38bdf8" },
              ]}
            />
          </View>
          <View style={styles.rowBetween}>
            <Text style={[styles.metaText, { color: theme.textMuted }]}>
              {formatPalmShareBytes(activeTransfer.bytesTransferred)} / {formatPalmShareBytes(activeTransfer.totalBytes)}
            </Text>
            <Text style={[styles.metaText, { color: "#38bdf8" }]}>
              {Math.round(activeTransfer.percent || 0)}% · {(activeTransfer.mbPerSec || 0).toFixed(1)} MB/s · ETA {formatEta(activeTransfer.etaSec)}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  subTitle: { fontSize: 13, fontWeight: "700" },
  authDigits: { fontSize: 14, fontWeight: "800", letterSpacing: 1.5 },
  handshakeBox: { borderRadius: 13, borderWidth: 1, padding: 11, gap: 8 },
  rowGap: { flexDirection: "row", gap: 8 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  smallBtn: { borderRadius: 10, paddingVertical: 8, alignItems: "center" },
  darkBtnText: { fontSize: 12.5, fontWeight: "800", color: "#041018" },
  lightBtnText: { fontSize: 12.5, fontWeight: "800", color: "#ffffff" },
  list: { gap: 8 },
  peerRow: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 12, borderWidth: 1, padding: 10 },
  flexOne: { flex: 1 },
  peerName: { fontSize: 13, fontWeight: "700" },
  peerSub: { fontSize: 11, fontWeight: "600" },
  pillBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 6 },
  pillText: { fontSize: 11.5, fontWeight: "700" },
  emptyText: { fontSize: 12, lineHeight: 17 },
  pickRow: { flexDirection: "row", gap: 8 },
  pickBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, borderWidth: 1, paddingVertical: 10 },
  pickText: { fontSize: 12.5, fontWeight: "700" },
  warnBox: { flexDirection: "row", alignItems: "flex-start", gap: 7, borderRadius: 11, borderWidth: 1, padding: 9 },
  warnText: { flex: 1, fontSize: 11.5, lineHeight: 16 },
  progressBox: { borderRadius: 12, borderWidth: 1, padding: 10, gap: 7 },
  cancelIconBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(239,68,68,0.16)", alignItems: "center", justifyContent: "center" },
  track: { height: 7, borderRadius: 999, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
  metaText: { fontSize: 11, fontWeight: "600" },
});
