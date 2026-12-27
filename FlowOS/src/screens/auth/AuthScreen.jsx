import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Eye, EyeOff, Lock, Mail, Sparkles, User } from "lucide-react-native";

import { useAuthStore } from "../../store/useAuthStore";
import { useAppTheme } from "../../store/useThemeStore";
import { useResponsive } from "../../utils/responsive";

const getPasswordStrength = (pw) => {
  if (!pw) return { score: 0, label: "", color: "#64748b", hint: "Use 6+ characters with numbers or symbols." };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 8 && /[A-Z]/.test(pw)) score += 1;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;

  if (score <= 1) return { score: 1, label: "Weak", color: "#ef4444", hint: "Add uppercase letters, numbers, or symbols." };
  if (score === 2) return { score: 2, label: "Medium", color: "#f59e0b", hint: "Add a symbol or make it 8+ characters for strong." };
  return { score: 3, label: "Strong", color: "#10b981", hint: "Great password strength!" };
};

export default function AuthScreen() {
  const { theme } = useAppTheme();
  const { horizontalPadding, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();

  const login = useAuthStore((s) => s.login);
  const signup = useAuthStore((s) => s.signup);

  const [mode, setMode] = useState("login"); // "login" | "signup"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const isSignup = mode === "signup";
  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const handleSubmit = async () => {
    setError(null);
    if (isSignup && !name.trim()) {
      setError("Please enter your name.");
      return;
    }
    if (!email.trim() || !password) {
      setError("Email and password are required.");
      return;
    }

    setSubmitting(true);
    Haptics.selectionAsync();
    const res = isSignup
      ? await signup({ name: name.trim(), email: email.trim(), password })
      : await login({ email: email.trim(), password });
    setSubmitting(false);

    if (res?.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(res?.error || "Authentication failed.");
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.flexOne}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + 32, paddingBottom: Math.max(insets.bottom, 20) + 16, paddingHorizontal: horizontalPadding, maxWidth: contentMaxWidth },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
            <Sparkles size={20} color={theme.accent} />
          </View>
          <Text style={[styles.title, { color: theme.text }]}>
            {isSignup ? "Create Account" : "Welcome Back"}
          </Text>
          <Text style={[styles.subtitle, { color: theme.textMuted }]}>
            {isSignup ? "Sync your FlowOS memories & profile securely." : "Sign in to continue your ambient companion."}
          </Text>

          {/* Login / Signup Toggle */}
          <View style={[styles.toggleRow, { backgroundColor: theme.surfaceSoft, borderColor: theme.border }]}>
            {["login", "signup"].map((tab) => {
              const active = mode === tab;
              return (
                <Pressable
                  key={tab}
                  onPress={() => { Haptics.selectionAsync(); setMode(tab); setError(null); }}
                  style={[styles.toggleBtn, active && { backgroundColor: theme.surfaceStrong, borderColor: theme.borderStrong }]}
                >
                  <Text style={[styles.toggleText, { color: active ? theme.text : theme.textMuted }]}>
                    {tab === "login" ? "Login" : "Sign Up"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.form}>
            {isSignup ? (
              <View style={[styles.inputWrap, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
                <User size={16} color={theme.textMuted} />
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Full Name"
                  placeholderTextColor={theme.textMuted}
                  style={[styles.input, { color: theme.text }]}
                />
              </View>
            ) : null}

            <View style={[styles.inputWrap, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
              <Mail size={16} color={theme.textMuted} />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="Email Address"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                keyboardType="email-address"
                style={[styles.input, { color: theme.text }]}
              />
            </View>

            <View style={[styles.inputWrap, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
              <Lock size={16} color={theme.textMuted} />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Password"
                placeholderTextColor={theme.textMuted}
                secureTextEntry={!showPassword}
                style={[styles.input, { color: theme.text }]}
              />
              <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={8} accessibilityLabel="Toggle password visibility">
                {showPassword ? <EyeOff size={18} color={theme.textMuted} /> : <Eye size={18} color={theme.textMuted} />}
              </Pressable>
            </View>

            {isSignup ? (
              <View style={styles.strengthWrap}>
                <View style={styles.barRow}>
                  {[1, 2, 3].map((step) => (
                    <View
                      key={step}
                      style={[
                        styles.barSegment,
                        { backgroundColor: strength.score >= step ? strength.color : theme.surfaceSoft },
                      ]}
                    />
                  ))}
                </View>
                <Text style={[styles.strengthHint, { color: strength.score ? strength.color : theme.textMuted }]}>
                  {strength.label ? `${strength.label} — ` : ""}
                  {strength.hint}
                </Text>
              </View>
            ) : null}

            {error ? <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text> : null}

            <Pressable
              onPress={handleSubmit}
              disabled={submitting}
              style={[styles.submitBtn, { backgroundColor: theme.accent, opacity: submitting ? 0.7 : 1 }]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={theme.accentText} />
              ) : (
                <Text style={[styles.submitText, { color: theme.accentText }]}>
                  {isSignup ? "Create Account" : "Sign In"}
                </Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flexOne: { flex: 1 },
  content: { flexGrow: 1, width: "100%", alignSelf: "center", justifyContent: "center" },
  badge: { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", marginBottom: 18 },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 6, marginBottom: 22 },
  toggleRow: { flexDirection: "row", padding: 4, borderRadius: 14, borderWidth: 1, gap: 4, marginBottom: 18 },
  toggleBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center", borderWidth: 1, borderColor: "transparent" },
  toggleText: { fontSize: 13, fontWeight: "700" },
  form: { gap: 14 },
  inputWrap: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  input: { flex: 1, fontSize: 15 },
  strengthWrap: { gap: 6, marginTop: -2 },
  barRow: { flexDirection: "row", gap: 6 },
  barSegment: { flex: 1, height: 4, borderRadius: 4 },
  strengthHint: { fontSize: 11, fontWeight: "600" },
  errorText: { fontSize: 12, fontWeight: "600" },
  submitBtn: { paddingVertical: 15, borderRadius: 999, alignItems: "center", justifyContent: "center", marginTop: 6 },
  submitText: { fontSize: 15, fontWeight: "700" },
});
