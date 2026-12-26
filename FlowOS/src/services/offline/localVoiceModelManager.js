import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LegacyFS from "expo-file-system/legacy";
import { isSherpaNativeAvailable } from "./sherpaAvailability";

const MANIFEST_KEY = "flowos-voice-models-manifest-v1";
const BASE_DIR = `${LegacyFS.documentDirectory || ""}flowos-voice-models`;

export const VOICE_MODEL_CATALOG = [
  // --- Hindi TTS (Piper VITS) ---
  {
    id: "hi_IN-rohan-medium",
    role: "tts_hi",
    gender: "male",
    name: "Hindi · Rohan (Male)",
    archiveName: "vits-piper-hi_IN-rohan-medium.tar.bz2",
    folderName: "vits-piper-hi_IN-rohan-medium",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-hi_IN-rohan-medium.tar.bz2",
    downloadMb: 64.1,
    diskMb: 82,
    license: "IITM IndicTTS",
    nonCommercial: false,
    note: "Recommended Hindi male voice (pair with Ryan EN)",
  },
  {
    id: "hi_IN-priyamvada-medium",
    role: "tts_hi",
    gender: "female",
    name: "Hindi · Priyamvada (Female)",
    archiveName: "vits-piper-hi_IN-priyamvada-medium.tar.bz2",
    folderName: "vits-piper-hi_IN-priyamvada-medium",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-hi_IN-priyamvada-medium.tar.bz2",
    downloadMb: 64.1,
    diskMb: 82,
    license: "CC BY-NC-SA 4.0",
    nonCommercial: true,
    note: "Female Hindi voice (Non-Commercial; pair with Lessac EN)",
  },
  {
    id: "hi_IN-pratham-medium",
    role: "tts_hi",
    gender: "male",
    name: "Hindi · Pratham (Male)",
    archiveName: "vits-piper-hi_IN-pratham-medium.tar.bz2",
    folderName: "vits-piper-hi_IN-pratham-medium",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-hi_IN-pratham-medium.tar.bz2",
    downloadMb: 64.1,
    diskMb: 82,
    license: "CC BY-NC-SA 4.0",
    nonCommercial: true,
    note: "Alt male Hindi voice (Non-Commercial)",
  },
  // --- English TTS (Piper VITS, gender-matched pairs) ---
  {
    id: "en_US-ryan-medium",
    role: "tts_en",
    gender: "male",
    name: "English · Ryan (Male)",
    archiveName: "vits-piper-en_US-ryan-medium.tar.bz2",
    folderName: "vits-piper-en_US-ryan-medium",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-ryan-medium.tar.bz2",
    downloadMb: 64.1,
    diskMb: 82,
    license: "CC BY-NC-SA 4.0",
    nonCommercial: true,
    note: "Matched Male Pair for Rohan Hindi (Non-Commercial)",
  },
  {
    id: "en_US-lessac-medium",
    role: "tts_en",
    gender: "female",
    name: "English · Lessac (Female)",
    archiveName: "vits-piper-en_US-lessac-medium.tar.bz2",
    folderName: "vits-piper-en_US-lessac-medium",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-lessac-medium.tar.bz2",
    downloadMb: 64.1,
    diskMb: 82,
    license: "Blizzard 2013",
    nonCommercial: false,
    note: "Matched Female Pair for Priyamvada Hindi",
  },
  // --- Offline STT (Whisper Multilingual HI + EN) ---
  {
    id: "whisper-tiny",
    role: "stt",
    gender: "neutral",
    name: "Whisper Tiny (HI + EN)",
    archiveName: "sherpa-onnx-whisper-tiny.tar.bz2",
    folderName: "sherpa-onnx-whisper-tiny",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2",
    downloadMb: 110.8,
    diskMb: 100,
    license: "MIT",
    nonCommercial: false,
    ramWarning: false,
    note: "Fastest multilingual HI+EN STT (keeps int8, prunes fp32)",
  },
  {
    id: "whisper-base",
    role: "stt",
    gender: "neutral",
    name: "Whisper Base (HI + EN)",
    archiveName: "sherpa-onnx-whisper-base.tar.bz2",
    folderName: "sherpa-onnx-whisper-base",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.tar.bz2",
    downloadMb: 197.9,
    diskMb: 165,
    license: "MIT",
    nonCommercial: false,
    ramWarning: true,
    note: "Higher accuracy, heavier RAM (~500 MB) alongside LFM 1.2B",
  },
];

export const VOICE_PAIRS = [
  { id: "male", label: "Male Pair", hi: "hi_IN-rohan-medium", en: "en_US-ryan-medium" },
  { id: "female", label: "Female Pair", hi: "hi_IN-priyamvada-medium", en: "en_US-lessac-medium" },
];

export const getVoiceModelMeta = (id) =>
  VOICE_MODEL_CATALOG.find((m) => m.id === id) || null;

let activeDownloads = new Map(); // modelId -> { resumable, abortController }

let cachedExtractionSdk = undefined;
const getExtractionSdk = () => {
  if (!isSherpaNativeAvailable()) return null;
  if (cachedExtractionSdk !== undefined) return cachedExtractionSdk;
  try {
    cachedExtractionSdk = require("react-native-sherpa-onnx/extraction");
  } catch {
    cachedExtractionSdk = null;
  }
  return cachedExtractionSdk;
};

const stripFileScheme = (uri) => String(uri || "").replace(/^file:\/\//i, "");

const ensureBaseDir = async () => {
  if (!BASE_DIR) throw new Error("Document directory unavailable");
  const info = await LegacyFS.getInfoAsync(BASE_DIR);
  if (!info.exists) {
    await LegacyFS.makeDirectoryAsync(BASE_DIR, { intermediates: true });
  }
};

export const getVoiceManifest = async () => {
  try {
    const raw = await AsyncStorage.getItem(MANIFEST_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const saveManifest = async (next) => {
  try { await AsyncStorage.setItem(MANIFEST_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
};

export const getInstalledModelPath = async (modelId) => {
  const manifest = await getVoiceManifest();
  const entry = manifest[modelId];
  if (!entry?.dir) return null;
  const info = await LegacyFS.getInfoAsync(`file://${stripFileScheme(entry.dir)}`);
  return info.exists ? stripFileScheme(entry.dir) : null;
};

const pruneWhisperFp32 = async (dirPath) => {
  try {
    const uri = `file://${stripFileScheme(dirPath)}`;
    const files = await LegacyFS.readDirectoryAsync(uri);
    for (const f of files) {
      // Keep *.int8.onnx and tokens.txt, delete heavy fp32 encoder/decoder
      if (f.endsWith(".onnx") && !f.includes("int8") && (f.includes("encoder") || f.includes("decoder"))) {
        await LegacyFS.deleteAsync(`${uri}/${f}`, { idempotent: true });
      }
    }
  } catch { /* safe ignore */ }
};

export const downloadVoiceModel = async (modelId, onProgress) => {
  const meta = getVoiceModelMeta(modelId);
  if (!meta) throw new Error(`Unknown voice model: ${modelId}`);
  const extraction = getExtractionSdk();
  if (!extraction?.extractArchive) {
    throw new Error("Rebuild the Android dev APK to enable sherpa-onnx native model extraction.");
  }

  await ensureBaseDir();
  const archiveUri = `${BASE_DIR}/${meta.archiveName}`;
  const targetDirUri = `${BASE_DIR}/${meta.folderName}`;
  const abortController = new AbortController();

  const resumable = LegacyFS.createDownloadResumable(
    meta.url,
    archiveUri,
    {},
    (dp) => {
      const total = dp.totalBytesExpectedToWrite || meta.downloadMb * 1048576;
      const pct = Math.max(0, Math.min(1, total > 0 ? dp.totalBytesWritten / total : 0));
      onProgress?.({
        stage: "download",
        progress: pct * 0.85,
        writtenMb: Number((dp.totalBytesWritten / 1048576).toFixed(1)),
        totalMb: Number((total / 1048576).toFixed(1)),
      });
    }
  );
  activeDownloads.set(modelId, { resumable, abortController });

  try {
    const dl = await resumable.downloadAsync();
    if (!dl?.uri) throw new Error("Download cancelled or empty.");

    onProgress?.({ stage: "extract", progress: 0.88, writtenMb: meta.downloadMb, totalMb: meta.downloadMb });
    await extraction.extractArchive(
      {
        modelId: meta.id,
        archivePath: stripFileScheme(dl.uri),
        format: "tar.bz2",
      },
      stripFileScheme(BASE_DIR),
      {
        force: true,
        signal: abortController.signal,
        showNotificationsEnabled: false,
        onProgress: (ev) => {
          const p = Math.max(0, Math.min(1, (ev?.percent || 0) / 100));
          onProgress?.({ stage: "extract", progress: 0.85 + p * 0.14, writtenMb: meta.downloadMb, totalMb: meta.downloadMb });
        },
      }
    );

    // Clean up compressed archive to save storage
    await LegacyFS.deleteAsync(archiveUri, { idempotent: true });

    // For Whisper STT, prune unused fp32 encoder/decoder files to save ~150-290 MB
    if (meta.role === "stt") {
      await pruneWhisperFp32(targetDirUri);
    }

    const dirInfo = await LegacyFS.getInfoAsync(targetDirUri);
    if (!dirInfo.exists) {
      throw new Error("Extracted model directory not found — archive structure mismatch.");
    }

    const manifest = await getVoiceManifest();
    manifest[meta.id] = {
      id: meta.id,
      role: meta.role,
      dir: stripFileScheme(targetDirUri),
      diskMb: meta.diskMb,
      installedAt: Date.now(),
    };
    await saveManifest(manifest);
    onProgress?.({ stage: "done", progress: 1, writtenMb: meta.downloadMb, totalMb: meta.downloadMb });
    return stripFileScheme(targetDirUri);
  } catch (err) {
    await LegacyFS.deleteAsync(archiveUri, { idempotent: true }).catch(() => {});
    throw err;
  } finally {
    activeDownloads.delete(modelId);
  }
};

export const cancelVoiceModelDownload = async (modelId) => {
  const entry = activeDownloads.get(modelId);
  if (!entry) return;
  try { await entry.resumable?.cancelAsync?.(); } catch { /* ignore */ }
  try { entry.abortController?.abort?.(); } catch { /* ignore */ }
  activeDownloads.delete(modelId);
};

export const deleteVoiceModel = async (modelId) => {
  const meta = getVoiceModelMeta(modelId);
  if (meta) {
    await LegacyFS.deleteAsync(`${BASE_DIR}/${meta.folderName}`, { idempotent: true }).catch(() => {});
    await LegacyFS.deleteAsync(`${BASE_DIR}/${meta.archiveName}`, { idempotent: true }).catch(() => {});
  }
  const manifest = await getVoiceManifest();
  delete manifest[modelId];
  await saveManifest(manifest);
};

export const clearAllVoiceModels = async () => {
  await LegacyFS.deleteAsync(BASE_DIR, { idempotent: true }).catch(() => {});
  await saveManifest({});
};

export const getTotalVoiceStorageMb = async () => {
  const manifest = await getVoiceManifest();
  return Object.values(manifest).reduce((sum, item) => sum + (Number(item?.diskMb) || 0), 0);
};
