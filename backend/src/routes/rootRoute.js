import { Router } from "express";

const router = Router();

const escapeHtml = (value) =>
    String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const buildStatusPage = ({ env, timestamp }) => {
    const safeEnv = escapeHtml(env);
    const safeTimestamp = escapeHtml(timestamp);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FlowOS API — Status</title>
  <style>
    :root {
      --bg: #070a12;
      --surface: rgba(15, 23, 42, 0.72);
      --border: rgba(148, 163, 184, 0.16);
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --emerald: #34d399;
      --amber: #fbbf24;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at 20% 20%, rgba(56, 189, 248, 0.14), transparent 42%),
        radial-gradient(circle at 80% 75%, rgba(52, 211, 153, 0.12), transparent 40%),
        var(--bg);
    }

    .card {
      width: 100%;
      max-width: 520px;
      padding: 36px 32px;
      border-radius: 20px;
      background: var(--surface);
      border: 1px solid var(--border);
      backdrop-filter: blur(18px);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }

    .top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 24px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .orb {
      width: 14px;
      height: 14px;
      border-radius: 999px;
      background: var(--emerald);
      box-shadow: 0 0 18px rgba(52, 211, 153, 0.8);
      animation: pulse 2.4s ease-in-out infinite;
    }

    @keyframes pulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.22); opacity: 0.72; }
    }

    .brand-name {
      font-size: 1rem;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text);
    }

    .env-badge {
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--accent);
      background: rgba(56, 189, 248, 0.12);
      border: 1px solid rgba(56, 189, 248, 0.28);
    }

    h1 {
      font-size: 1.75rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 10px;
    }

    .subtitle {
      font-size: 0.95rem;
      line-height: 1.55;
      color: var(--muted);
      margin-bottom: 28px;
    }

    .meta-grid {
      display: grid;
      gap: 12px;
      margin-bottom: 24px;
    }

    .meta-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      border-radius: 12px;
      background: rgba(2, 6, 23, 0.55);
      border: 1px solid rgba(148, 163, 184, 0.12);
    }

    .meta-label {
      font-size: 0.8rem;
      color: var(--muted);
    }

    .meta-value {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.85rem;
      color: var(--text);
    }

    .status-online {
      color: var(--emerald);
      font-weight: 600;
    }

    .health-link {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      padding: 13px 18px;
      border-radius: 12px;
      font-size: 0.92rem;
      font-weight: 600;
      text-decoration: none;
      color: #041018;
      background: linear-gradient(135deg, #38bdf8, #34d399);
      transition: transform 0.15s ease, opacity 0.15s ease;
    }

    .health-link:hover {
      transform: translateY(-1px);
      opacity: 0.94;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="top-row">
      <div class="brand">
        <span class="orb" aria-hidden="true"></span>
        <span class="brand-name">FlowOS API</span>
      </div>
      <span class="env-badge">${safeEnv}</span>
    </div>

    <h1>API Server is Running</h1>
    <p class="subtitle">
      Proactive, screenless voice-first AI companion backend. All systems are online and ready to handle ambient session requests.
    </p>

    <section class="meta-grid" aria-label="Server status details">
      <div class="meta-item">
        <span class="meta-label">Status</span>
        <span class="meta-value status-online" id="health-status">Checking /health…</span>
      </div>
      <div class="meta-item">
        <span class="meta-label">Live Timestamp (UTC)</span>
        <span class="meta-value" id="live-timestamp">${safeTimestamp}</span>
      </div>
      <div class="meta-item">
        <span class="meta-label">Health Endpoint</span>
        <span class="meta-value">GET /health</span>
      </div>
    </section>

    <a class="health-link" href="/health">View /health JSON Response →</a>
  </main>

  <script>
    const timestampEl = document.getElementById("live-timestamp");
    const statusEl = document.getElementById("health-status");

    const updateClock = () => {
      timestampEl.textContent = new Date().toISOString();
    };
    updateClock();
    setInterval(updateClock, 1000);

    fetch("/health")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Unhealthy"))))
      .then((data) => {
        statusEl.textContent = data.status === "ok" ? "● Operational" : "● Degraded";
      })
      .catch(() => {
        statusEl.textContent = "● Unreachable";
        statusEl.style.color = "#fbbf24";
      });
  </script>
</body>
</html>`;
};

router.get("/", (_req, res) => {
    const env = process.env.NODE_ENV || "development";
    const timestamp = new Date().toISOString();

    res.status(200).type("html").send(buildStatusPage({ env, timestamp }));
});

export default router;
