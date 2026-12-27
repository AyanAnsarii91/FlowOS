import { Linking, PermissionsAndroid, Platform } from "react-native";
import { canAuthenticate } from "../../native/system/personal/biometricService";

const getRequiredPermissionsForApi = () => {
  if (Platform.OS !== "android") return [];
  const api = Number(Platform.Version) || 0;
  const perms = [];
  if (api >= 31) {
    if (PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN) perms.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN);
    if (PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE) perms.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE);
    if (PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT) perms.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
  }
  if (api >= 33 && PermissionsAndroid.PERMISSIONS.NEARBY_WIFI_DEVICES) {
    perms.push(PermissionsAndroid.PERMISSIONS.NEARBY_WIFI_DEVICES);
  } else if (PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION) {
    perms.push(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  }
  if (api >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
    perms.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
  return perms;
};

const summarizeGroup = (results, keys) => {
  const existing = keys.filter(Boolean);
  if (!existing.length) return "granted";
  const vals = existing.map((k) => results[k] || "unknown");
  if (vals.every((v) => v === "granted")) return "granted";
  if (vals.some((v) => v === "blocked" || v === "never_ask_again")) return "blocked";
  if (vals.some((v) => v === "denied")) return "denied";
  return "unknown";
};

export const checkPalmSharePerms = async (prevDetails = {}) => {
  const bio = await canAuthenticate();
  const biometric = bio?.available ? "granted" : (bio?.status || "unavailable");
  if (Platform.OS !== "android") {
    return {
      nearbyBt: "unavailable",
      wifiLoc: "unavailable",
      notifications: "unavailable",
      biometric,
      details: {},
    };
  }
  const api = Number(Platform.Version) || 0;
  const details = {};
  for (const p of getRequiredPermissionsForApi()) {
    try {
      const ok = await PermissionsAndroid.check(p);
      if (ok) {
        details[p] = "granted";
      } else {
        details[p] = prevDetails[p] === "never_ask_again" || prevDetails[p] === "blocked" ? "blocked" : "denied";
      }
    } catch {
      details[p] = "unknown";
    }
  }
  const nearbyBt = api >= 31
    ? summarizeGroup(details, [
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ])
    : summarizeGroup(details, [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION]);
  const wifiLoc = api >= 33
    ? summarizeGroup(details, [PermissionsAndroid.PERMISSIONS.NEARBY_WIFI_DEVICES])
    : summarizeGroup(details, [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION]);
  const notifications = api >= 33
    ? summarizeGroup(details, [PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS])
    : "granted";
  return { nearbyBt, wifiLoc, notifications, biometric, details };
};

export const requestPalmSharePerms = async (group = "all", prevDetails = {}) => {
  if (Platform.OS !== "android") return checkPalmSharePerms(prevDetails);
  const api = Number(Platform.Version) || 0;
  let perms = [];
  if (group === "notifications") {
    if (api >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
      perms = [PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS];
    }
  } else if (group === "wifi") {
    perms = api >= 33
      ? [PermissionsAndroid.PERMISSIONS.NEARBY_WIFI_DEVICES].filter(Boolean)
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION].filter(Boolean);
  } else if (group === "nearby") {
    perms = api >= 31
      ? [
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        ].filter(Boolean)
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION].filter(Boolean);
  } else {
    perms = getRequiredPermissionsForApi();
  }
  if (!perms.length) return checkPalmSharePerms(prevDetails);
  let nextDetails = { ...prevDetails };
  try {
    const res = await PermissionsAndroid.requestMultiple(perms);
    nextDetails = { ...nextDetails, ...res };
  } catch { /* safe ignore */ }
  return checkPalmSharePerms(nextDetails);
};

export const openAppSettings = () => {
  try { return Linking.openSettings(); } catch { return Promise.resolve(); }
};
