import { createStepTimer } from "../utils/stepTimer.js";

/**
 * Runs primary Gemini model with a hedged parallel fallback after hedgeDelayMs,
 * cancelling the losing request cleanly via AbortController and logging full waterfall timing.
 */
export const runWithHedgedChain = async ({
    models,
    runner,
    label,
    timeoutsMs = [4000, 4500],
    hedgeDelayMs = 1800,
    bytes = 0,
    signal = null,
    isFallbackError,
    withTimeout,
    fallbackChain,
}) => {
    if (!models.length) {
        const err = new Error(`${label} failed: No models configured`);
        err.statusCode = 502;
        throw err;
    }
    if (models.length === 1) {
        return fallbackChain({ models, runner, label, timeoutsMs, signal });
    }

    const timer = createStepTimer(label);
    const [primaryModel, fallbackModel] = models;
    const primaryTimeout = timeoutsMs?.[0] || 4000;
    const fallbackTimeout = timeoutsMs?.[1] || 4500;
    let primaryMs = -1;
    let fallbackMs = -1;
    let hedgeWaitMs = 0;
    let settled = false;
    let hedgeTimer = null;
    const controllers = [];

    const makeSignal = () => {
        const c = new AbortController();
        controllers.push(c);
        if (signal) {
            if (signal.aborted) c.abort();
            else signal.addEventListener("abort", () => c.abort(), { once: true });
        }
        return c;
    };
    const abortOthers = (winner) => {
        let abortedCount = 0;
        for (const c of controllers) {
            if (c !== winner) {
                try { c.abort(); abortedCount += 1; } catch { /* ignore */ }
            }
        }
        return abortedCount > 0;
    };

    return new Promise((resolve, reject) => {
        let failures = 0;
        let lastErr = null;
        let launchedFallback = false;

        const onFailure = (err) => {
            if (settled) return;
            if (signal?.aborted) {
                settled = true;
                if (hedgeTimer) clearTimeout(hedgeTimer);
                reject(err);
                return;
            }
            if (err?.name === "AbortError") return;
            lastErr = err;
            failures += 1;
            if (!launchedFallback && isFallbackError(err)) {
                launchFallback();
                return;
            }
            if (failures >= (launchedFallback ? 2 : 1)) {
                settled = true;
                if (hedgeTimer) clearTimeout(hedgeTimer);
                console.warn(
                    `[hedge] ${label} FAIL bytes=${bytes} hedge_wait_ms=${hedgeWaitMs} primary_model=${primaryModel} primary_ms=${primaryMs} fallback_model=${fallbackModel} fallback_ms=${fallbackMs} winner=none aborted_loser=false total_ms=${timer.elapsed()} err=${lastErr?.message}`
                );
                const wrapped = new Error(`${label} failed: ${lastErr?.message || "All models failed"}`);
                wrapped.statusCode = 502;
                reject(wrapped);
            }
        };

        const launchFallback = () => {
            if (settled || launchedFallback) return;
            launchedFallback = true;
            hedgeWaitMs = timer.elapsed();
            if (hedgeTimer) { clearTimeout(hedgeTimer); hedgeTimer = null; }
            const fbStart = timer.elapsed();
            const fbCtrl = makeSignal();
            withTimeout(runner(fallbackModel, fbCtrl.signal), fallbackTimeout, `${label} (${fallbackModel})`, fbCtrl.signal)
                .then((output) => {
                    fallbackMs = timer.elapsed() - fbStart;
                    if (settled) return;
                    settled = true;
                    const abortedLoser = abortOthers(fbCtrl);
                    const totalMs = timer.elapsed();
                    console.log(
                        `[hedge] ${label} bytes=${bytes} hedge_wait_ms=${hedgeWaitMs} primary_model=${primaryModel} primary_ms=${primaryMs} fallback_model=${fallbackModel} fallback_ms=${fallbackMs} winner=${fallbackModel} aborted_loser=${abortedLoser} total_ms=${totalMs}`
                    );
                    resolve({ output, modelName: fallbackModel, geminiMs: totalMs });
                })
                .catch((err) => {
                    fallbackMs = timer.elapsed() - fbStart;
                    onFailure(err);
                });
        };

        const pStart = timer.elapsed();
        const pCtrl = makeSignal();
        hedgeTimer = setTimeout(() => { if (!settled) launchFallback(); }, hedgeDelayMs);

        withTimeout(runner(primaryModel, pCtrl.signal), primaryTimeout, `${label} (${primaryModel})`, pCtrl.signal)
            .then((output) => {
                primaryMs = timer.elapsed() - pStart;
                if (settled) return;
                settled = true;
                if (hedgeTimer) clearTimeout(hedgeTimer);
                const abortedLoser = abortOthers(pCtrl);
                const totalMs = timer.elapsed();
                console.log(
                    `[hedge] ${label} bytes=${bytes} hedge_wait_ms=${hedgeWaitMs} primary_model=${primaryModel} primary_ms=${primaryMs} fallback_model=${fallbackModel} fallback_ms=${fallbackMs} winner=${primaryModel} aborted_loser=${abortedLoser} total_ms=${totalMs}`
                );
                resolve({ output, modelName: primaryModel, geminiMs: totalMs });
            })
            .catch((err) => {
                primaryMs = timer.elapsed() - pStart;
                onFailure(err);
            });
    });
};
