import { useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { File } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { ArrowLeft, Camera, LogOut, Pencil, Save, User, X } from "lucide-react-native";

import { useAuthStore } from "../../store/useAuthStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";
import DobDropdownPicker from "../../components/profile/DobDropdownPicker";

const MAX_AVATAR_BYTES = 115 * 1024;
const QUALITY_STEPS = [0.75, 0.55, 0.35, 0.2];
const GENDER_OPTIONS = ["Male", "Female", "Other", "Prefer not to say"];

const formatPhoneSmart = (raw) => {
  const cleaned = String(raw || "").trim().replace(/[\s\-().]/g, "");
  if (!cleaned) return { phone: "", code: "" };
  if (cleaned.startsWith("+")) {
    const digits = cleaned.slice(1).replace(/\D/g, "");
    const m = `+${digits}`.match(/^\+(\d{1,3})/);
    return { phone: `+${digits}`, code: m ? `+${m[1]}` : "" };
  }
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 10) return { phone: `+91${digits}`, code: "+91" };
  return { phone: cleaned, code: "" };
};

const detectCountryCode = (raw) => {
  const cleaned = String(raw || "").trim().replace(/[\s\-().]/g, "");
  if (cleaned.startsWith("+")) {
    const m = cleaned.match(/^\+(\d{1,3})/);
    return m ? `+${m[1]}` : "+";
  }
  return cleaned.replace(/\D/g, "").length === 10 ? "+91" : "+91";
};

const buildDraft = (u) => ({
  name: u?.name || "", phone: u?.phone || "", dob: u?.dob || "", gender: u?.gender || "",
  address: {
    line: u?.address?.line || "", city: u?.address?.city || u?.city || "",
    state: u?.address?.state || "", country: u?.address?.country || "", pincode: u?.address?.pincode || "",
  },
  occupation: u?.occupation || "", bio: u?.bio || "",
});

const compressAvatarToLimit = async (uri) => {
  let lastUri = uri;
  for (const compress of QUALITY_STEPS) {
    const result = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 300 } }], { compress, format: ImageManipulator.SaveFormat.JPEG });
    lastUri = result.uri;
    try {
      const info = new File(result.uri);
      if (info.exists && typeof info.size === "number" && info.size <= MAX_AVATAR_BYTES) return result.uri;
    } catch { return result.uri; }
  }
  return lastUri;
};

export default function ProfileScreen({ onBack }) {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const uploadAvatar = useAuthStore((s) => s.uploadAvatar);
  const logout = useAuthStore((s) => s.logout);

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(() => buildDraft(user));
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const startEdit = () => { Haptics.selectionAsync(); setDraft(buildDraft(user)); setFeedback(null); setIsEditing(true); };
  const cancelEdit = () => { Haptics.selectionAsync(); setDraft(buildDraft(user)); setFeedback(null); setIsEditing(false); };
  const setAddr = (key, val) => setDraft((d) => ({ ...d, address: { ...d.address, [key]: val } }));

  const handlePickAvatar = async () => {
    setFeedback(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { setFeedback({ type: "error", text: "Photo library permission is required." }); return; }
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
    if (picked.canceled || !picked.assets?.[0]?.uri) return;
    setUploadingAvatar(true);
    try {
      const res = await uploadAvatar(await compressAvatarToLimit(picked.assets[0].uri));
      if (res?.ok) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); setFeedback({ type: "ok", text: "Profile photo updated." }); }
      else setFeedback({ type: "error", text: res?.error || "Avatar upload failed." });
    } catch (err) { setFeedback({ type: "error", text: err?.message || "Could not process image." }); }
    finally { setUploadingAvatar(false); }
  };

  const handleSave = async () => {
    if (!draft.name.trim()) { setFeedback({ type: "error", text: "Name cannot be empty." }); return; }
    const { phone } = formatPhoneSmart(draft.phone);
    setSaving(true);
    setFeedback(null);
    const res = await updateProfile({
      name: draft.name.trim(), phone, dob: draft.dob.trim(), gender: draft.gender,
      address: {
        line: draft.address.line.trim(), city: draft.address.city.trim(),
        state: draft.address.state.trim(), country: draft.address.country.trim(), pincode: draft.address.pincode.trim(),
      },
      occupation: draft.occupation.trim(), bio: draft.bio.trim(),
    });
    setSaving(false);
    if (res?.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setFeedback({ type: "ok", text: "Profile updated & synced to isolated AI memory." });
      setIsEditing(false);
    } else setFeedback({ type: "error", text: res?.error || "Update failed." });
  };

  const renderField = (label, value, onChangeText, placeholder, opts = {}) => (
    <View style={styles.fieldRow}>
      <Text style={[styles.label, { color: theme.textMuted }]}>{label}</Text>
      {isEditing && !opts.readOnly ? (
        <TextInput
          value={value} onChangeText={onChangeText} onBlur={opts.onBlur} placeholder={placeholder}
          placeholderTextColor={theme.textMuted} multiline={opts.multiline} keyboardType={opts.keyboardType}
          maxLength={opts.maxLength} textAlignVertical={opts.multiline ? "top" : "center"}
          style={[styles.input, opts.multiline && styles.textArea, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
        />
      ) : (
        <Text style={[styles.valueText, { color: value ? theme.text : theme.textMuted }]}>{value || "Not set"}</Text>
      )}
    </View>
  );

  const addrDisplay = [user?.address?.line, user?.address?.city || user?.city, user?.address?.state, user?.address?.country, user?.address?.pincode].filter(Boolean).join(", ");
  const phoneBadge = detectCountryCode(isEditing ? draft.phone : user?.phone);

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 20) + 28, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth }]} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              {onBack ? <Pressable onPress={onBack} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}><ArrowLeft size={18} color={theme.text} /></Pressable> : null}
              <Text style={[styles.title, { color: theme.text }]}>Profile</Text>
            </View>
            {!isEditing ? (
              <Pressable onPress={startEdit} style={[styles.editPill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Pencil size={13} color={theme.accent} /><Text style={[styles.editPillText, { color: theme.accent }]}>Edit</Text>
              </Pressable>
            ) : (
              <Pressable onPress={cancelEdit} style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}><X size={18} color={theme.textMuted} /></Pressable>
            )}
          </View>

          <View style={styles.avatarSection}>
            <Pressable onPress={handlePickAvatar} disabled={uploadingAvatar} style={styles.avatarWrap}>
              {user?.avatarUrl ? <Image source={{ uri: user.avatarUrl }} style={styles.avatarImg} /> : <View style={[styles.avatarPlaceholder, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}><User size={40} color={theme.textMuted} /></View>}
              <View style={[styles.camBadge, { backgroundColor: theme.accent }]}>{uploadingAvatar ? <ActivityIndicator size="small" color={theme.accentText} /> : <Camera size={14} color={theme.accentText} />}</View>
            </Pressable>
            <Text style={[styles.emailCaption, { color: theme.textMuted }]}>{user?.email || ""}</Text>
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {renderField("NAME", isEditing ? draft.name : user?.name, (v) => setDraft((d) => ({ ...d, name: v })), "Full name", { maxLength: 80 })}
            {renderField("EMAIL (READ-ONLY)", user?.email, null, "", { readOnly: true })}

            <View style={styles.fieldRow}>
              <View style={styles.labelRow}>
                <Text style={[styles.label, { color: theme.textMuted }]}>PHONE</Text>
                <View style={[styles.codeBadge, { backgroundColor: theme.accentSoft }]}><Text style={[styles.codeText, { color: theme.accent }]}>{phoneBadge}</Text></View>
              </View>
              {isEditing ? (
                <TextInput
                  value={draft.phone} onChangeText={(v) => setDraft((d) => ({ ...d, phone: v }))}
                  onBlur={() => setDraft((d) => ({ ...d, phone: formatPhoneSmart(d.phone).phone }))}
                  placeholder="9876543210 or +1..." placeholderTextColor={theme.textMuted} keyboardType="phone-pad"
                  style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}
                />
              ) : (
                <Text style={[styles.valueText, { color: user?.phone ? theme.text : theme.textMuted }]}>{user?.phone || "Not set"}</Text>
              )}
            </View>

            <View style={styles.fieldRow}>
              <Text style={[styles.label, { color: theme.textMuted }]}>DATE OF BIRTH</Text>
              {isEditing ? <DobDropdownPicker value={draft.dob} onChange={(v) => setDraft((d) => ({ ...d, dob: v }))} /> : <Text style={[styles.valueText, { color: user?.dob ? theme.text : theme.textMuted }]}>{user?.dob || "Not set"}</Text>}
            </View>

            <View style={styles.fieldRow}>
              <Text style={[styles.label, { color: theme.textMuted }]}>GENDER</Text>
              {isEditing ? (
                <View style={styles.chipRow}>
                  {GENDER_OPTIONS.map((g) => {
                    const active = draft.gender === g;
                    return (
                      <Pressable key={g} onPress={() => { Haptics.selectionAsync(); setDraft((d) => ({ ...d, gender: active ? "" : g })); }} style={[styles.chip, { backgroundColor: active ? theme.accentSoft : theme.surfaceSoft, borderColor: active ? theme.accent : theme.border }]}>
                        <Text style={[styles.chipText, { color: active ? theme.accent : theme.textSecondary }]}>{g}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Text style={[styles.valueText, { color: user?.gender ? theme.text : theme.textMuted }]}>{user?.gender || "Not set"}</Text>
              )}
            </View>

            {isEditing ? (
              <>
                {renderField("ADDRESS LINE", draft.address.line, (v) => setAddr("line", v), "Street / House no.")}
                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>{renderField("CITY", draft.address.city, (v) => setAddr("city", v), "Dewas")}</View>
                  <View style={{ flex: 1 }}>{renderField("STATE", draft.address.state, (v) => setAddr("state", v), "MP")}</View>
                </View>
                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>{renderField("COUNTRY", draft.address.country, (v) => setAddr("country", v), "India")}</View>
                  <View style={{ flex: 1 }}>{renderField("PINCODE", draft.address.pincode, (v) => setAddr("pincode", v), "455001", { keyboardType: "number-pad", maxLength: 10 })}</View>
                </View>
              </>
            ) : renderField("ADDRESS", addrDisplay, null, "", { readOnly: true })}

            {renderField("OCCUPATION", isEditing ? draft.occupation : user?.occupation, (v) => setDraft((d) => ({ ...d, occupation: v })), "e.g. Student / Developer", { maxLength: 80 })}
            {renderField("ABOUT / BIO", isEditing ? draft.bio : user?.bio, (v) => setDraft((d) => ({ ...d, bio: v })), "Short bio for personalized AI context (max 300 chars)...", { multiline: true, maxLength: 300 })}
          </View>

          {feedback ? <Text style={[styles.feedback, { color: feedback.type === "ok" ? theme.success : theme.danger }]}>{feedback.text}</Text> : null}

          {isEditing ? (
            <View style={styles.editActions}>
              <Pressable onPress={cancelEdit} style={[styles.actionBtn, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}><Text style={[styles.cancelText, { color: theme.text }]}>Cancel</Text></Pressable>
              <Pressable onPress={handleSave} disabled={saving} style={[styles.actionBtn, styles.saveBtn, { backgroundColor: theme.accent }]}>
                {saving ? <ActivityIndicator size="small" color={theme.accentText} /> : (<><Save size={15} color={theme.accentText} /><Text style={[styles.saveText, { color: theme.accentText }]}>Save</Text></>)}
              </Pressable>
            </View>
          ) : (
            <Pressable onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); logout(); }} style={[styles.logoutBtn, { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder }]}>
              <LogOut size={16} color={theme.dangerText} /><Text style={[styles.logoutText, { color: theme.dangerText }]}>Log Out</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 }, content: { width: "100%", alignSelf: "center", gap: 16 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, headerLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  editPill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  editPillText: { fontSize: 13, fontWeight: "700" }, title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.5 },
  avatarSection: { alignItems: "center", gap: 8, marginVertical: 4 }, avatarWrap: { width: 98, height: 98, position: "relative" },
  avatarImg: { width: 98, height: 98, borderRadius: 49 }, avatarPlaceholder: { width: 98, height: 98, borderRadius: 49, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  camBadge: { position: "absolute", right: 2, bottom: 2, width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  emailCaption: { fontSize: 13, fontWeight: "500" }, card: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 14 },
  fieldRow: { gap: 5 }, labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  codeBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }, codeText: { fontSize: 11, fontWeight: "700" },
  label: { fontSize: 10, fontWeight: "700", letterSpacing: 1.3 }, valueText: { fontSize: 15, fontWeight: "500" },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 }, textArea: { minHeight: 82 },
  twoCol: { flexDirection: "row", gap: 10 }, chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 }, chipText: { fontSize: 12, fontWeight: "600" },
  feedback: { fontSize: 13, fontWeight: "600", textAlign: "center" }, editActions: { flexDirection: "row", gap: 10 },
  actionBtn: { flex: 1, paddingVertical: 14, borderRadius: 999, borderWidth: 1, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  saveBtn: { flexDirection: "row", gap: 7 }, cancelText: { fontSize: 14, fontWeight: "600" }, saveText: { fontSize: 14, fontWeight: "700" },
  logoutBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, borderRadius: 999, borderWidth: 1, marginTop: 4 },
  logoutText: { fontSize: 14, fontWeight: "700" },
});
