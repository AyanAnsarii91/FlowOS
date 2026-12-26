import { useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react-native";

import { ONBOARDING_STEPS } from "./onboarding/onboardingSteps";
import OnboardingIllustrations from "./onboarding/OnboardingIllustrations";

export default function PalmShareOnboardingModal({
  visible,
  theme,
  permissions,
  gestureModeEnabled,
  onClose,
  onStartPalmShare,
  onRequestPermissions,
  onEnableGestureMode,
  onOpenGestureTest,
  onSetDismissed,
}) {
  const insets = useSafeAreaInsets();
  const [stepIdx, setStepIdx] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [actionSuccess, setActionSuccess] = useState(false);
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const advanceTimerRef = useRef(null);

  const step = ONBOARDING_STEPS[stepIdx] || ONBOARDING_STEPS[0];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === ONBOARDING_STEPS.length - 1;
  const permsGranted = permissions?.nearbyBt === "granted" && permissions?.wifiLoc === "granted";

  useEffect(() => {
    if (visible) {
      setStepIdx(0);
      setActionSuccess(false);
    }
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    };
  }, [visible]);

  useEffect(() => {
    setActionSuccess(false);
    fadeAnim.setValue(0.2);
    Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [stepIdx, fadeAnim]);

  const scheduleAutoAdvance = () => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    setActionSuccess(true);
    advanceTimerRef.current = setTimeout(() => {
      setStepIdx((prev) => Math.min(ONBOARDING_STEPS.length - 1, prev + 1));
    }, 1200);
  };

  const handleClose = async (forceDismiss = false) => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    if (dontShowAgain || forceDismiss) {
      await onSetDismissed?.(true);
    }
    onClose?.();
  };

  const handlePrimaryAction = async () => {
    Haptics.selectionAsync();
    if (step.actionKey === "permissions") {
      const res = await onRequestPermissions?.();
      const ok = res?.nearbyBt === "granted" && res?.wifiLoc === "granted";
      if (ok) scheduleAutoAdvance();
      return;
    }
    if (step.actionKey === "enable_gesture") {
      const ok = await onEnableGestureMode?.();
      if (ok !== false) scheduleAutoAdvance();
    }
  };

  const handleSecondaryAction = async () => {
    Haptics.selectionAsync();
    if (step.secondaryKey === "gesture_test") {
      await handleClose(false);
      onOpenGestureTest?.();
    }
  };

  const handleStart = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (dontShowAgain) await onSetDismissed?.(true);
    await onStartPalmShare?.();
    onClose?.();
  };

  return (
    <Modal visible={Boolean(visible)} animationType="fade" transparent={false} onRequestClose={() => handleClose(false)}>
      <View style={[styles.root, { backgroundColor: theme.bg, paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
        <LinearGradient colors={theme.bgGradient} style={StyleSheet.absoluteFill} />

        <View style={styles.topRow}>
          <Text style={[styles.counter, { color: theme.textMuted }]}>
            {stepIdx + 1} / {ONBOARDING_STEPS.length}
          </Text>
          <Pressable onPress={() => handleClose(false)} style={[styles.skipBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}>
            <Text style={[styles.skipText, { color: theme.text }]}>Skip</Text>
            <X size={14} color={theme.textMuted} />
          </Pressable>
        </View>

        <Animated.View style={[styles.body, { opacity: fadeAnim }]}>
          <View style={[styles.visualCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <OnboardingIllustrations
              stepKey={step.key}
              permsGranted={permsGranted || actionSuccess}
              theme={theme}
            />
          </View>

          <Text style={[styles.title, { color: theme.text }]}>{step.title}</Text>
          <Text style={[styles.desc, { color: theme.textMuted }]}>{step.description}</Text>

          {step.hint ? (
            <View style={[styles.hintBox, { backgroundColor: "rgba(56,189,248,0.1)", borderColor: "rgba(56,189,248,0.35)" }]}>
              <Text style={styles.hintText}>{step.hint}</Text>
            </View>
          ) : null}

          {step.actionLabel ? (
            <Pressable
              onPress={handlePrimaryAction}
              style={[
                styles.actionBtn,
                { backgroundColor: actionSuccess || (step.actionKey === "permissions" && permsGranted) || (step.actionKey === "enable_gesture" && gestureModeEnabled) ? "#10b981" : theme.accent },
              ]}
            >
              {actionSuccess || (step.actionKey === "permissions" && permsGranted) ? (
                <Check size={16} color="#041018" strokeWidth={3} />
              ) : null}
              <Text style={[styles.actionBtnText, { color: "#041018" }]}>
                {actionSuccess ? "Done! Continuing…" : step.actionLabel}
              </Text>
            </Pressable>
          ) : null}

          {step.secondaryLabel ? (
            <Pressable
              onPress={handleSecondaryAction}
              style={[styles.secondaryBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <Text style={[styles.secondaryText, { color: theme.accent }]}>{step.secondaryLabel}</Text>
            </Pressable>
          ) : null}

          {isLast ? (
            <View style={styles.finalBtns}>
              <Pressable onPress={handleStart} style={[styles.actionBtn, { backgroundColor: "#10b981", width: "100%" }]}>
                <Text style={[styles.actionBtnText, { color: "#041018" }]}>Start PalmShare</Text>
              </Pressable>
              <Pressable
                onPress={() => handleClose(false)}
                style={[styles.secondaryBtn, { backgroundColor: theme.surface, borderColor: theme.border, width: "100%" }]}
              >
                <Text style={[styles.secondaryText, { color: theme.text }]}>Review Later</Text>
              </Pressable>
            </View>
          ) : null}
        </Animated.View>

        <View style={styles.footer}>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync();
              setDontShowAgain((v) => !v);
            }}
            style={styles.checkRow}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: dontShowAgain ? theme.accent : theme.borderStrong || theme.border,
                  backgroundColor: dontShowAgain ? theme.accent : "transparent",
                },
              ]}
            >
              {dontShowAgain ? <Check size={12} color={theme.accentText} strokeWidth={3} /> : null}
            </View>
            <Text style={[styles.checkLabel, { color: theme.textMuted }]}>Don't show again</Text>
          </Pressable>

          <View style={styles.dotsRow}>
            {ONBOARDING_STEPS.map((s, idx) => {
              const active = idx === stepIdx;
              return (
                <Pressable
                  key={s.key}
                  onPress={() => setStepIdx(idx)}
                  style={[styles.dot, { width: active ? 20 : 8, backgroundColor: active ? theme.accent : theme.border }]}
                />
              );
            })}
          </View>

          <View style={styles.navRow}>
            <Pressable
              disabled={isFirst}
              onPress={() => { Haptics.selectionAsync(); setStepIdx((p) => Math.max(0, p - 1)); }}
              style={[styles.navBtn, { backgroundColor: theme.surface, borderColor: theme.border, opacity: isFirst ? 0.35 : 1 }]}
            >
              <ArrowLeft size={16} color={theme.text} />
              <Text style={[styles.navText, { color: theme.text }]}>Back</Text>
            </Pressable>
            {!isLast ? (
              <Pressable
                onPress={() => { Haptics.selectionAsync(); setStepIdx((p) => Math.min(ONBOARDING_STEPS.length - 1, p + 1)); }}
                style={[styles.navBtn, { backgroundColor: theme.accent, borderColor: theme.accent }]}
              >
                <Text style={[styles.navText, { color: theme.accentText }]}>Next</Text>
                <ArrowRight size={16} color={theme.accentText} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => handleClose(false)}
                style={[styles.navBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <Text style={[styles.navText, { color: theme.text }]}>Done</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, justifyContent: "space-between" },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  counter: { fontSize: 12.5, fontWeight: "700", letterSpacing: 0.8 },
  skipBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  skipText: { fontSize: 12, fontWeight: "700" },
  body: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingVertical: 10 },
  visualCard: { width: "100%", borderRadius: 22, borderWidth: 1, padding: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 23, fontWeight: "800", textAlign: "center", letterSpacing: -0.4 },
  desc: { fontSize: 13.5, lineHeight: 20, textAlign: "center", maxWidth: 340 },
  hintBox: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, width: "100%" },
  hintText: { fontSize: 12, lineHeight: 17, textAlign: "center", fontWeight: "600", color: "#38bdf8" },
  actionBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 13, paddingVertical: 12, paddingHorizontal: 20, minWidth: 220 },
  actionBtnText: { fontSize: 14, fontWeight: "800" },
  secondaryBtn: { borderRadius: 13, borderWidth: 1, paddingVertical: 11, paddingHorizontal: 20, alignItems: "center", minWidth: 220 },
  secondaryText: { fontSize: 13.5, fontWeight: "700" },
  finalBtns: { width: "100%", gap: 10, marginTop: 4 },
  footer: { gap: 12 },
  checkRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  checkbox: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  checkLabel: { fontSize: 12.5, fontWeight: "600" },
  dotsRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  dot: { height: 8, borderRadius: 4 },
  navRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  navBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 13, borderWidth: 1, paddingVertical: 11 },
  navText: { fontSize: 13.5, fontWeight: "700" },
});
