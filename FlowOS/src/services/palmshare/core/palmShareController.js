import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import {
  acceptConnection, addConnectionInitiatedListener, addConnectionResultListener,
  addEndpointFoundListener, addEndpointLostListener, addFileReceivedListener,
  addTransferUpdateListener, cancelPayload, connectToEndpoint, disconnectFromEndpoint,
  hasEnhancedNearby, hasScreenshotToFile, hasStreamingSave, isNearbyAvailable,
  rejectConnection, sendFile, startAdvertising, startDiscovery, stopAll,
} from "../../native/comms/nearbyShareService";
import { saveFileUriToDownloads } from "../../native/system/files/filesService";
import { authenticate } from "../../native/system/personal/biometricService";
import { checkPalmSharePerms, openAppSettings, requestPalmSharePerms } from "./palmSharePermissions";
import { canDrawOverlays, hideOverlay, showStatusPill } from "../../native/ui/skydiveExtrasService";
import {
  appendPalmShareHistory,
  formatPalmShareBytes,
  getPalmShareStoreSnapshot,
  hydratePalmShareStore,
  isKnownPeerName,
  isSensitiveFile,
  rememberKnownPeer,
} from "./palmShareStore";

const KEEP_AWAKE_TAG = "palmshare_transfer";
const PROGRESS_THROTTLE_MS = 220;

const initialPermState = {
  nearbyBt: "unknown",
  wifiLoc: "unknown",
  notifications: "unknown",
  biometric: "unknown",
  details: {},
};

let runtime = {
  mode: "idle", // "idle" | "advertising" | "discovering" | "connected"
  busy: false,
  statusText: "Ready for offline P2P share",
  errorText: "",
  peers: [], // [{ endpointId, endpointName }]
  incomingRequest: null, // { endpointId, endpointName, authToken }
  connectedPeer: null, // { endpointId, endpointName }
  activeTransfer: null, // { payloadIdStr, direction, fileName, mimeType, bytesTransferred, totalBytes, percent, mbPerSec, etaSec, startedAt, status }
  permissions: { ...initialPermState },
};

const listeners = new Set();
let unsubs = [];
let listenersAttached = false;
let lastProgressEmitAt = 0;
let transferMetaByPayload = new Map(); // payloadIdStr -> { direction, fileName, mimeType, sizeBytes, startedAt }
let overlayPillActive = false;

const emitState = () => {
  const snap = getPalmShareState();
  listeners.forEach((cb) => {
    try { cb(snap); } catch { /* safe ignore */ }
  });
};

const patchRuntime = (patch) => {
  runtime = { ...runtime, ...patch };
  emitState();
};

export const getPalmShareState = () => ({
  ...runtime,
  peers: [...runtime.peers],
  incomingRequest: runtime.incomingRequest ? { ...runtime.incomingRequest } : null,
  connectedPeer: runtime.connectedPeer ? { ...runtime.connectedPeer } : null,
  activeTransfer: runtime.activeTransfer ? { ...runtime.activeTransfer } : null,
  permissions: { ...runtime.permissions, details: { ...(runtime.permissions.details || {}) } },
  capabilities: {
    isNearbyAvailable,
    hasEnhancedNearby,
    hasStreamingSave,
    hasScreenshotToFile,
  },
});

export const subscribePalmShareState = (cb) => {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const isPalmShareTransferActive = () => Boolean(runtime.activeTransfer && runtime.activeTransfer.status === "in_progress");

const setKeepAwake = async (on) => {
  try {
    const { settings } = getPalmShareStoreSnapshot();
    if (on && settings.keepScreenAwake) await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    else await deactivateKeepAwake(KEEP_AWAKE_TAG);
  } catch { /* non-fatal */ }
};

const updateOverlayPill = async (text, hide = false) => {
  try {
    const allowed = await canDrawOverlays();
    if (!Boolean(allowed?.granted ?? allowed)) return;
    if (hide) {
      if (overlayPillActive) {
        overlayPillActive = false;
        await hideOverlay();
      }
      return;
    }
    overlayPillActive = true;
    await showStatusPill(text);
  } catch { /* safe ignore */ }
};

const logSummary = ({ direction, fileName, sizeBytes, status, avgMBps, durationMs }) => {
  console.log(
    `[palmshare] dir=${direction} file="${fileName}" size_bytes=${Math.round(Number(sizeBytes) || 0)} status=${status} avg_mbps=${Number(avgMBps || 0).toFixed(2)} duration_ms=${Math.round(durationMs || 0)}`
  );
};

export const checkPalmSharePermissions = async () => {
  const permissions = await checkPalmSharePerms(runtime.permissions.details || {});
  patchRuntime({ permissions });
  return permissions;
};

export const requestPalmSharePermissions = async (group = "all") => {
  const permissions = await requestPalmSharePerms(group, runtime.permissions.details || {});
  patchRuntime({ permissions });
  return permissions;
};

export const openPalmShareAppSettings = openAppSettings;

const finishTransfer = async (payloadIdStr, status, extra = {}) => {
  const meta = transferMetaByPayload.get(payloadIdStr) || runtime.activeTransfer || {};
  transferMetaByPayload.delete(payloadIdStr);
  const durationMs = Math.max(1, Date.now() - (meta.startedAt || Date.now()));
  const sizeBytes = Number(extra.sizeBytes ?? meta.sizeBytes ?? runtime.activeTransfer?.totalBytes ?? 0);
  const avgMBps = sizeBytes > 0 ? (sizeBytes / (1024 * 1024)) / (durationMs / 1000) : 0;
  const direction = meta.direction || runtime.activeTransfer?.direction || "send";
  const fileName = extra.fileName || meta.fileName || runtime.activeTransfer?.fileName || `palmshare_${payloadIdStr}`;
  await setKeepAwake(false);
  await updateOverlayPill("", true);
  patchRuntime({
    activeTransfer: null,
    statusText: status === "success" ? `${direction === "recv" ? "Saved" : "Sent"} ${fileName}` : `Transfer ${status}`,
    errorText: status === "failure" ? (extra.reason || "Transfer failed") : "",
  });
  logSummary({ direction, fileName, sizeBytes, status, avgMBps, durationMs });
  await appendPalmShareHistory({
    direction,
    fileName,
    sizeBytes,
    mimeType: extra.mimeType || meta.mimeType || "application/octet-stream",
    avgMBps,
    status,
    savedUri: extra.savedUri || "",
    sourceDeleted: Boolean(extra.sourceDeleted),
  });
};

const handleIncomingFile = async (event) => {
  const payloadIdStr = String(event?.payloadIdStr ?? event?.payloadId ?? "");
  const { settings } = getPalmShareStoreSnapshot();
  const srcUri = event?.localUri || event?.uri || "";
  const fileName = event?.fileName || `palmshare_${payloadIdStr || Date.now()}`;
  const mimeType = event?.mimeType || "application/octet-stream";
  const expectedSize = Number(event?.sizeBytes) || undefined;
  patchRuntime({ statusText: `Saving ${fileName}…` });
  const saved = await saveFileUriToDownloads({
    sourceUri: srcUri,
    fileName,
    mimeType,
    subfolder: settings.saveSubfolder || "PalmShare",
    expectedSizeBytes: expectedSize,
    deleteSourceAfterVerify: true,
  });
  if (saved?.ok) {
    await finishTransfer(payloadIdStr, "success", {
      fileName: saved.displayName || fileName,
      mimeType: saved.mimeType || mimeType,
      sizeBytes: Number(saved.sizeBytes) || expectedSize || 0,
      savedUri: saved.uri,
      sourceDeleted: saved.sourceDeleted,
    });
  } else {
    await finishTransfer(payloadIdStr, "failure", {
      fileName,
      mimeType,
      sizeBytes: expectedSize || 0,
      reason: saved?.reason === "native_unavailable" ? "Rebuild dev APK for streaming save" : (saved?.reason || "save_failed"),
    });
  }
};

const ensureListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;
  unsubs = [
    addEndpointFoundListener((evt) => {
      if (!evt?.endpointId) return;
      const existing = runtime.peers.filter((p) => p.endpointId !== evt.endpointId);
      patchRuntime({ peers: [...existing, { endpointId: evt.endpointId, endpointName: evt.endpointName || "Nearby Device" }] });
    }),
    addEndpointLostListener((evt) => {
      if (!evt?.endpointId) return;
      patchRuntime({ peers: runtime.peers.filter((p) => p.endpointId !== evt.endpointId) });
    }),
    addConnectionInitiatedListener(async (evt) => {
      if (!evt?.endpointId) return;
      const { settings } = getPalmShareStoreSnapshot();
      if (settings.autoAcceptKnownPeers && isKnownPeerName(evt.endpointName)) {
        const res = await acceptConnection(evt.endpointId);
        if (res?.ok) {
          patchRuntime({ incomingRequest: null, statusText: `Auto-accepting ${evt.endpointName}…` });
          return;
        }
      }
      patchRuntime({
        incomingRequest: {
          endpointId: evt.endpointId,
          endpointName: evt.endpointName || "Nearby Device",
          authToken: evt.authToken || "",
        },
        statusText: `Connection request from ${evt.endpointName || "device"}`,
      });
    }),
    addConnectionResultListener(async (evt) => {
      if (!evt?.endpointId) return;
      if (evt.connected) {
        const found = runtime.peers.find((p) => p.endpointId === evt.endpointId);
        const peerName = runtime.incomingRequest?.endpointName || found?.endpointName || "Connected Peer";
        await rememberKnownPeer(peerName);
        patchRuntime({
          mode: "connected",
          incomingRequest: null,
          connectedPeer: { endpointId: evt.endpointId, endpointName: peerName },
          statusText: `Connected to ${peerName}`,
          errorText: "",
        });
      } else {
        const wasConnected = runtime.connectedPeer?.endpointId === evt.endpointId;
        if (wasConnected && isPalmShareTransferActive()) {
          await finishTransfer(runtime.activeTransfer.payloadIdStr, "failure", { reason: "Peer disconnected" });
        }
        patchRuntime({
          mode: wasConnected ? "idle" : runtime.mode,
          connectedPeer: wasConnected ? null : runtime.connectedPeer,
          incomingRequest: runtime.incomingRequest?.endpointId === evt.endpointId ? null : runtime.incomingRequest,
          statusText: wasConnected ? "Peer disconnected" : runtime.statusText,
        });
      }
    }),
    addTransferUpdateListener((evt) => {
      const idStr = String(evt?.payloadIdStr ?? evt?.payloadId ?? "");
      if (!idStr) return;
      const bytesTransferred = Number(evt?.bytesTransferred) || 0;
      const totalBytes = Number(evt?.totalBytes) || 0;
      if (evt.state === "in_progress") {
        let meta = transferMetaByPayload.get(idStr);
        if (!meta) {
          meta = { direction: "recv", fileName: "Incoming file…", mimeType: "application/octet-stream", sizeBytes: totalBytes, startedAt: Date.now() };
          transferMetaByPayload.set(idStr, meta);
          setKeepAwake(true);
        }
        const now = Date.now();
        if (now - lastProgressEmitAt < PROGRESS_THROTTLE_MS && runtime.activeTransfer?.payloadIdStr === idStr) return;
        lastProgressEmitAt = now;
        const effectiveTotal = totalBytes > 0 ? totalBytes : (meta.sizeBytes || 0);
        const elapsedSec = Math.max(0.05, (now - meta.startedAt) / 1000);
        const mbPerSec = (bytesTransferred / (1024 * 1024)) / elapsedSec;
        const percent = effectiveTotal > 0 ? Math.min(100, (bytesTransferred / effectiveTotal) * 100) : 0;
        const etaSec = effectiveTotal > bytesTransferred && mbPerSec > 0.01
          ? ((effectiveTotal - bytesTransferred) / (1024 * 1024)) / mbPerSec
          : null;
        patchRuntime({
          activeTransfer: {
            payloadIdStr: idStr,
            direction: meta.direction,
            fileName: meta.fileName,
            mimeType: meta.mimeType,
            bytesTransferred,
            totalBytes: effectiveTotal,
            percent,
            mbPerSec,
            etaSec,
            startedAt: meta.startedAt,
            status: "in_progress",
          },
        });
        updateOverlayPill(`PalmShare · ${Math.round(percent)}% · ${mbPerSec.toFixed(1)} MB/s`);
      } else if (evt.state === "success") {
        const meta = transferMetaByPayload.get(idStr);
        if (meta?.direction === "send") {
          finishTransfer(idStr, "success", { sizeBytes: totalBytes > 0 ? totalBytes : meta.sizeBytes });
        }
      } else if (evt.state === "failure" || evt.state === "canceled") {
        finishTransfer(idStr, evt.state, { reason: evt.state === "canceled" ? "Canceled" : "Transfer failed" });
      }
    }),
    addFileReceivedListener((evt) => {
      handleIncomingFile(evt);
    }),
  ];
};

const detachListeners = () => {
  unsubs.forEach((fn) => {
    try { fn?.(); } catch { /* safe ignore */ }
  });
  unsubs = [];
  listenersAttached = false;
};

const ensureNearbyPerms = async () => {
  const perms = await requestPalmSharePermissions("all");
  if (perms.nearbyBt !== "granted" || perms.wifiLoc !== "granted") {
    patchRuntime({ errorText: "Grant Bluetooth & Nearby/Location permissions to connect offline." });
    return false;
  }
  return true;
};

export const startReceiving = async () => {
  await hydratePalmShareStore();
  ensureListeners();
  if (!(await ensureNearbyPerms())) return { ok: false, reason: "permission_denied" };
  const { settings } = getPalmShareStoreSnapshot();
  patchRuntime({ busy: true, errorText: "", statusText: "Making device visible…" });
  const res = await startAdvertising(settings.deviceName || "FlowOS Device");
  patchRuntime({
    busy: false,
    mode: res?.ok ? "advertising" : "idle",
    statusText: res?.ok ? `Visible as "${settings.deviceName}"` : "Could not start receiving",
    errorText: res?.ok ? "" : (res?.reason || "advertise_failed"),
  });
  return res;
};

export const startScanning = async () => {
  await hydratePalmShareStore();
  ensureListeners();
  if (!(await ensureNearbyPerms())) return { ok: false, reason: "permission_denied" };
  patchRuntime({ busy: true, peers: [], errorText: "", statusText: "Scanning nearby devices…" });
  const res = await startDiscovery();
  patchRuntime({
    busy: false,
    mode: res?.ok ? "discovering" : "idle",
    statusText: res?.ok ? "Scanning for receivers…" : "Could not start scan",
    errorText: res?.ok ? "" : (res?.reason || "discovery_failed"),
  });
  return res;
};

export const connectPeer = async (endpointId) => {
  ensureListeners();
  const { settings } = getPalmShareStoreSnapshot();
  patchRuntime({ busy: true, errorText: "", statusText: "Requesting connection…" });
  const res = await connectToEndpoint(endpointId, settings.deviceName || "FlowOS Device");
  patchRuntime({
    busy: false,
    errorText: res?.ok ? "" : (res?.reason || "connect_failed"),
    statusText: res?.ok ? "Waiting for peer to accept…" : "Connection failed",
  });
  return res;
};

export const respondConnection = async (endpointId, accept) => {
  const res = accept ? await acceptConnection(endpointId) : await rejectConnection(endpointId);
  patchRuntime({
    incomingRequest: null,
    errorText: res?.ok ? "" : (res?.reason || "respond_failed"),
    statusText: accept ? "Connecting…" : "Connection rejected",
  });
  return res;
};

export const disconnectPeer = async (endpointId) => {
  const target = endpointId || runtime.connectedPeer?.endpointId;
  if (!target) return { ok: true };
  if (isPalmShareTransferActive()) await cancelActiveTransfer();
  const res = await disconnectFromEndpoint(target);
  patchRuntime({
    mode: "idle",
    connectedPeer: null,
    statusText: "Disconnected",
    errorText: "",
  });
  return res;
};

export const sendFileItem = async (item) => {
  if (!runtime.connectedPeer?.endpointId) {
    patchRuntime({ errorText: "Connect to a nearby device first." });
    return { ok: false, reason: "not_connected" };
  }
  if (!item?.uri) return { ok: false, reason: "no_file" };
  if (item.isDirectory) {
    patchRuntime({ errorText: "Folders are not directly supported yet. Pick individual files." });
    return { ok: false, reason: "folder_unsupported" };
  }
  const { settings } = getPalmShareStoreSnapshot();
  const needBio = settings.biometricMode === "always" || (settings.biometricMode === "sensitive_only" && isSensitiveFile(item.fileName, settings.sensitiveExtensions));
  if (needBio) {
    const bioRes = await authenticate({ title: "Confirm PalmShare Send", subtitle: `${item.fileName} (${formatPalmShareBytes(item.sizeBytes)})` });
    if (!bioRes?.ok) {
      patchRuntime({ errorText: "Biometric verification canceled or failed." });
      return { ok: false, reason: bioRes?.reason || "biometric_failed" };
    }
  }
  const startedAt = Date.now();
  await setKeepAwake(true);
  patchRuntime({ errorText: "", statusText: `Sending ${item.fileName}…` });
  const res = await sendFile(runtime.connectedPeer.endpointId, item.uri, {
    fileName: item.fileName,
    mimeType: item.mimeType,
    sizeBytes: Number(item.sizeBytes) || undefined,
  });
  if (!res?.ok) {
    await setKeepAwake(false);
    patchRuntime({ errorText: res?.reason || "send_failed", statusText: "Send failed" });
    return res;
  }
  const idStr = String(res.payloadIdStr ?? res.payloadId ?? "");
  transferMetaByPayload.set(idStr, {
    direction: "send",
    fileName: res.fileName || item.fileName,
    mimeType: res.mimeType || item.mimeType || "application/octet-stream",
    sizeBytes: Number(res.sizeBytes ?? item.sizeBytes) || 0,
    startedAt,
  });
  patchRuntime({
    activeTransfer: {
      payloadIdStr: idStr,
      direction: "send",
      fileName: res.fileName || item.fileName,
      mimeType: res.mimeType || item.mimeType || "application/octet-stream",
      bytesTransferred: 0,
      totalBytes: Number(res.sizeBytes ?? item.sizeBytes) || 0,
      percent: 0,
      mbPerSec: 0,
      etaSec: null,
      startedAt,
      status: "in_progress",
    },
  });
  updateOverlayPill(`PalmShare · 0% · Sending`);
  return res;
};

export const cancelActiveTransfer = async () => {
  const idStr = runtime.activeTransfer?.payloadIdStr;
  if (!idStr) return { ok: false, reason: "no_active_transfer" };
  const res = await cancelPayload(idStr);
  if (!res?.ok && res?.reason === "native_unavailable") {
    await finishTransfer(idStr, "canceled", { reason: "Stopped locally (rebuild APK for native cancel)" });
    return { ok: true, localOnly: true };
  }
  return res;
};

export const stopSession = async () => {
  await setKeepAwake(false);
  await updateOverlayPill("", true);
  await stopAll();
  transferMetaByPayload.clear();
  detachListeners();
  patchRuntime({
    mode: "idle",
    busy: false,
    peers: [],
    incomingRequest: null,
    connectedPeer: null,
    activeTransfer: null,
    statusText: "Stopped",
    errorText: "",
  });
  return { ok: true };
};
