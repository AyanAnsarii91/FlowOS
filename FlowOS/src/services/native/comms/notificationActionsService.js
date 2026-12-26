import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

const NotifNative = Platform.OS === "android" ? requireOptionalNativeModule("FlowNotifications") : null;

export const addNotificationRemovedListener = (cb) => {
  if (!NotifNative?.addListener || typeof cb !== "function") return () => {};
  try {
    const sub = NotifNative.addListener("onNotificationRemoved", cb);
    return () => { try { sub?.remove?.(); } catch { /* safe ignore */ } };
  } catch { return () => {}; }
};

export const drainBufferedNotificationEvents = async () => {
  if (!NotifNative?.drainBufferedEvents) return [];
  try { return JSON.parse((await NotifNative.drainBufferedEvents()) || "[]"); } catch { return []; }
};

export const getActiveNotifications = async (limit = 25) => {
  if (!NotifNative?.getActiveNotifications) return [];
  try { return JSON.parse((await NotifNative.getActiveNotifications(Number(limit))) || "[]"); } catch { return []; }
};

export const dismissNotification = async (key) => {
  if (!NotifNative?.dismissNotification || !key) return false;
  try { return await NotifNative.dismissNotification(String(key)); } catch { return false; }
};

export const triggerNotificationAction = async (key, actionIndex = 0) => {
  if (!NotifNative?.triggerAction || !key) return false;
  try { return await NotifNative.triggerAction(String(key), Number(actionIndex)); } catch { return false; }
};

export const replyToNotification = async (key, text) => {
  if (!NotifNative?.replyToNotification || !key || !text) return false;
  try { return await NotifNative.replyToNotification(String(key), String(text)); } catch { return false; }
};
