import { performance } from "node:perf_hooks";

/**
 * Lightweight monotonic step timer for exact millisecond waterfall logs.
 * Format: dt=123ms total=1456ms
 */
export const createStepTimer = (startTag = "") => {
    const t0 = performance.now();
    let prev = t0;
    const mark = () => {
        const now = performance.now();
        const dt = Math.round(now - prev);
        const total = Math.round(now - t0);
        prev = now;
        return { dt, total, fmt: `dt=${dt}ms total=${total}ms` };
    };
    const elapsed = () => Math.round(performance.now() - t0);
    return { t0, tag: startTag, mark, elapsed };
};
