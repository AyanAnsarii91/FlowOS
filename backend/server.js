import "dotenv/config";

import app from "./src/app.js";
import { connectDB } from "./src/config/db.js";
import { printStartupBanner } from "./src/utils/startupBanner.js";
import { getCachedWakeGreeting } from "./src/services/ttsService.js";

const PORT = Number(process.env.PORT) || 5000;
const ENV = process.env.NODE_ENV || "development";

const startServer = async () => {
    const { host, name } = await connectDB();

    app.listen(PORT, () => {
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
