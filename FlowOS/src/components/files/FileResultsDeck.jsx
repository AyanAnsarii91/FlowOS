import { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { FileText, Folder, Image as ImageIcon, Film, Music, Archive } from "lucide-react-native";
import { formatFileSize, getExtension } from "../../services/native/system/files/fileManagerService";

const getFileIcon = (item) => {
  if (item?.isDirectory) return { Icon: Folder, color: "#f59e0b" };
  const ext = getExtension(item?.name || item?.path);
  if ([".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic"].includes(ext)) return { Icon: ImageIcon, color: "#38bdf8" };
  if ([".mp4", ".mkv", ".avi", ".mov", ".webm"].includes(ext)) return { Icon: Film, color: "#a78bfa" };
  if ([".mp3", ".wav", ".m4a", ".flac", ".ogg"].includes(ext)) return { Icon: Music, color: "#10b981" };
  if ([".zip", ".rar", ".7z", ".apk"].includes(ext)) return { Icon: Archive, color: "#fb7185" };
  return { Icon: FileText, color: "#94a3b8" };
};

export default function FileResultsDeck({ items = [], theme, onSelectIndex }) {
  const anims = useRef([]);
  const list = Array.isArray(items) ? items.slice(0, 6) : [];

  useEffect(() => {
    anims.current = list.map(() => new Animated.Value(0));
    const seq = anims.current.map((v, i) =>
      Animated.timing(v, {
        toValue: 1,
        duration: 210,
        delay: i * 45,
        useNativeDriver: true,
      })
    );
    Animated.parallel(seq).start();
  }, [list.length, list[0]?.path]);

  if (!list.length) return null;

  return (
    <View style={styles.deck}>
      {list.map((item, idx) => {
        const val = anims.current[idx] || new Animated.Value(1);
        const { Icon, color } = getFileIcon(item);
        const tx = val.interpolate({ inputRange: [0, 1], outputRange: [18, 0] });
        return (
          <Animated.View
            key={item.path || `${item.name}_${idx}`}
            style={{ opacity: val, transform: [{ translateX: tx }] }}
          >
            <Pressable
              onPress={() => onSelectIndex?.(idx + 1, item)}
              style={[styles.row, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
            >
              <View style={styles.numBadge}>
                <Text style={styles.numText}>{idx + 1}</Text>
              </View>
              <Icon size={15} color={color} />
              <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={[styles.size, { color: theme.textMuted }]}>
                {item.isDirectory ? "DIR" : formatFileSize(item.sizeBytes)}
              </Text>
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  deck: { gap: 6, width: "100%" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  numBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(56,189,248,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  numText: { fontSize: 10.5, fontWeight: "800", color: "#38bdf8" },
  name: { flex: 1, fontSize: 12.5, fontWeight: "600" },
  size: { fontSize: 10.5, fontWeight: "600" },
});
