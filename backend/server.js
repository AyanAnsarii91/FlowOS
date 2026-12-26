import "dotenv/config";
import http from "http";

import app from "./src/app.js";
import { connectDB } from "./src/config/db.js";
import { printStartupBanner } from "./src/utils/startupBanner.js";
import { getCachedWakeGreeting } from "./src/services/ttsService.js";
import { attachLiveVoiceWs } from "./src/services/liveVoiceWs.js";

const PORT = Number(process.env.PORT) || 5000;
const ENV = process.env.NODE_ENV || "development";

const startServer = async () => {
    const { host, name } = await connectDB();
    const server = http.createServer(app);
    attachLiveVoiceWs(server);

    server.listen(PORT, "0.0.0.0", () => {
        printStartupBanner({
            port: PORT,
            env: ENV,
            dbHost: host,
            dbName: name,
        });
        // Pre-warm bare wake greeting MP3 in background (never blocks requests)
        getCachedWakeGreeting().catch(() => { });
    });
};

startServer();
