import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";

import { devUser } from "./middleware/devUser.js";
import { optionalAuth } from "./middleware/authMiddleware.js";
import { apiRateLimiter } from "./middleware/rateLimiter.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import rootRoute from "./routes/rootRoute.js";
import authRoutes from "./routes/authRoutes.js";
import profileRoutes from "./routes/profileRoutes.js";
import memoryRoutes from "./routes/memoryRoutes.js";
import assistantRoutes from "./routes/assistantRoutes.js";
import visionRoutes from "./routes/visionRoutes.js";

const app = express();

// Security headers (relaxed inline policy solely for the built-in status page on /)
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                scriptSrc: ["'self'", "'unsafe-inline'"],
                connectSrc: ["'self'"],
            },
        },
    })
);

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

// Root HTML status page
app.use("/", rootRoute);

// Health check JSON endpoint
app.get("/health", (_req, res) => {
    res.status(200).json({
        status: "ok",
        service: "FlowOS API",
        environment: process.env.NODE_ENV || "development",
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
    });
});

// Rate limit all /api routes
app.use("/api", apiRateLimiter);

// Public & JWT-protected Auth / Profile routes
app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);

// Core RAG & Memory API routes (strict per-user scoping via optionalAuth; devUser fallback when no token)
app.use("/api/memory", optionalAuth, devUser, memoryRoutes);
app.use("/api/assistant", optionalAuth, devUser, assistantRoutes);

// JWT-protected Hybrid Vision endpoints (locate UI element & screen status Q&A)
app.use("/api/vision", visionRoutes);

// 404 & global error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
