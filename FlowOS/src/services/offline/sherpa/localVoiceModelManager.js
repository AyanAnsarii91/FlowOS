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
  // --- Streaming STT (OnlineRecognizer · English Fast) ---
  {
    id: "streaming-zipformer-en-20m",
    role: "stt",
    mode: "streaming",
    modelType: "transducer",
    gender: "neutral",
    name: "Live Streaming (EN · Fast)",
    archiveName: "sherpa-onnx-streaming-zipformer-en-20M-2023-02-17.tar.bz2",
    folderName: "sherpa-onnx-streaming-zipformer-en-20M-2023-02-17",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17.tar.bz2",
    downloadMb: 128,
    diskMb: 55,
    license: "Apache 2.0",
    nonCommercial: false,
    ramWarning: false,
    note: "Real-time partial captions in English mode (prunes fp32)",
  },
  // --- Offline STT (Whisper Multilingual HI + EN) ---
  {
    id: "whisper-tiny",
    role: "stt",
    mode: "batch",
    gender: "neutral",
    name: "Whisper Tiny (HI + EN · Batch)",
    archiveName: "sherpa-onnx-whisper-tiny.tar.bz2",
    folderName: "sherpa-onnx-whisper-tiny",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2",
    downloadMb: 110.8,
    diskMb: 100,
    license: "MIT",
    nonCommercial: false,
    ramWarning: false,
    note: "Hindi/Hinglish/Auto batch STT (keeps int8, prunes fp32)",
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
const installedPathCache = new Map(); // modelId -> string | null (invalidated on saveManifest)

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
  installedPathCache.clear();
  try { await AsyncStorage.setItem(MANIFEST_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
};

export const getInstalledModelPath = async (modelId) => {
  if (!modelId) return null;
  if (installedPathCache.has(modelId)) return installedPathCache.get(modelId);
  const manifest = await getVoiceManifest();
  const entry = manifest[modelId];
  if (!entry?.dir) {
    installedPathCache.set(modelId, null);
    return null;
  }
  const cleanDir = stripFileScheme(entry.dir);
  const info = await LegacyFS.getInfoAsync(`file://${cleanDir}`);
  const resolved = info.exists ? cleanDir : null;
  installedPathCache.set(modelId, resolved);
  return resolved;
};

/**
 * Component-wise STT pruner: for each component (encoder, decoder, joiner),
 * delete non-int8 .onnx ONLY if at least one *int8*.onnx exists for that component.
 * Always keeps tokens.txt and bpe.model.
 */
export const selectFilesToPrune = (fileNames = []) => {
  const components = ["encoder", "decoder", "joiner"];
  const toDelete = [];
  for (const comp of components) {
    const compOnnx = fileNames.filter((f) => f.endsWith(".onnx") && f.startsWith(comp));
    const hasInt8 = compOnnx.some((f) => f.includes("int8"));
    if (!hasInt8) continue;
    for (const f of compOnnx) {
      if (!f.includes("int8")) toDelete.push(f);
    }
  }
  return toDelete;
};

const pruneNonInt8Stt = async (dirPath) => {
  try {
    const uri = `file://${stripFileScheme(dirPath)}`;
    const files = await LegacyFS.readDirectoryAsync(uri);
    const toDelete = selectFilesToPrune(files);
    for (const f of toDelete) {
      await LegacyFS.deleteAsync(`${uri}/${f}`, { idempotent: true });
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
    if (typeof dl.status === "number" && (dl.status < 200 || dl.status >= 300)) {
      throw new Error(`Model download failed (HTTP ${dl.status}). Check Wi-Fi and try again.`);
    }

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

    // Prune fp32 encoder/decoder/joiner ONLY when matching int8 exists
    if (meta.role === "stt") {
      await pruneNonInt8Stt(targetDirUri);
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
