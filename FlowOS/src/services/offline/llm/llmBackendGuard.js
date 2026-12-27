/**
 * OpenCL GPU crash-guard & per-model CPU-vs-GPU benchmark store for LiteRT-LM.
 * Protects Realme 12x (Mali-G57 MC2) against native SIGSEGV/driver kills:
 * sets gpu_probe_in_progress=true BEFORE loading GPU, clears only after a
 * 1-token smoke decode succeeds; if stale on next run, auto-locks back to "cpu".
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const GPU_PROBE_KEY = "flowos_gpu_probe_in_progress_v1";
const GPU_LOCKED_KEY = "flowos_gpu_locked_cpu_v1";
const BENCH_RESULTS_KEY = "flowos_backend_bench_v1";

let lastGuardNotice = "";

export const getGpuGuardNotice = () => lastGuardNotice;
export const clearGpuGuardNotice = () => { lastGuardNotice = ""; };

export const markGpuProbeStarted = async (modelId = "") => {
  try {
    await AsyncStorage.setItem(GPU_PROBE_KEY, JSON.stringify({ modelId, ts: Date.now() }));
  } catch { /* safe ignore */ }
};

export const markGpuProbeSucceeded = async () => {
  try {
    await AsyncStorage.removeItem(GPU_PROBE_KEY);
    await AsyncStorage.removeItem(GPU_LOCKED_KEY);
  } catch { /* safe ignore */ }
};

/**
 * Pure check helper (unit-testable): given raw AsyncStorage probe flag,
 * determines whether to force-revert back to "cpu".
 */
export const evaluateGpuCrashState = (rawProbeFlag, requestedBackend = "cpu") => {
  if (!rawProbeFlag) return { backend: requestedBackend, reverted: false, notice: "" };
  return {
    backend: "cpu",
    reverted: requestedBackend === "gpu" || requestedBackend === "auto",
    notice: "GPU driver crashed last run — reverted safely to CPU.",
  };
};

/**
 * Checks for a stale crash flag before loading LiteRT-LM.
 * If stale, locks GPU off, clears the probe flag, and forces "cpu".
 */
export const checkAndResolveSafeBackend = async ({ requested = "cpu", modelId = "" } = {}) => {
  try {
    const rawProbe = await AsyncStorage.getItem(GPU_PROBE_KEY);
    if (rawProbe) {
      await AsyncStorage.removeItem(GPU_PROBE_KEY);
      await AsyncStorage.setItem(GPU_LOCKED_KEY, JSON.stringify({ modelId, ts: Date.now() }));
      const res = evaluateGpuCrashState(rawProbe, requested);
      lastGuardNotice = res.notice;
      console.warn(`[llm:guard] ${res.notice}`);
      return { backend: "cpu", reverted: true, notice: res.notice };
    }

    if (requested === "auto") {
      const bench = await getBackendBenchmark(modelId);
      const locked = await AsyncStorage.getItem(GPU_LOCKED_KEY);
      if (locked || !bench?.winner) {
        return { backend: "cpu", reverted: false, notice: locked ? "GPU previously locked — using CPU." : "" };
      }
      return { backend: bench.winner, reverted: false, notice: "" };
    }

    if (requested === "gpu" || requested === "npu") {
      return { backend: requested, reverted: false, notice: "" };
    }
    return { backend: "cpu", reverted: false, notice: "" };
  } catch {
    return { backend: "cpu", reverted: false, notice: "" };
  }
};

export const getBackendBenchmark = async (modelId) => {
  if (!modelId) return null;
  try {
    const raw = await AsyncStorage.getItem(BENCH_RESULTS_KEY);
    const all = raw ? JSON.parse(raw) : {};
    return all[modelId] || null;
  } catch {
    return null;
  }
};

export const saveBackendBenchmark = async (modelId, entry) => {
  if (!modelId || !entry) return null;
  try {
    const raw = await AsyncStorage.getItem(BENCH_RESULTS_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[modelId] = { ...entry, ts: Date.now() };
    await AsyncStorage.setItem(BENCH_RESULTS_KEY, JSON.stringify(all));
    return all[modelId];
  } catch {
    return entry;
  }
};

export const resetGpuCrashLock = async () => {
  lastGuardNotice = "";
  try {
    await AsyncStorage.removeItem(GPU_PROBE_KEY);
    await AsyncStorage.removeItem(GPU_LOCKED_KEY);
  } catch { /* safe ignore */ }
};
