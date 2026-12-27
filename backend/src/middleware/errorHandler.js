/**
 * Handles requests to unknown routes with a structured 404 JSON response.
 */
export const notFoundHandler = (req, res, _next) => {
    res.status(404).json({
        success: false,
        error: `Route not found: ${req.method} ${req.originalUrl}`,
    });
};

/**
 * Global Express error handling middleware with structured debug logging.
 */
export const errorHandler = (err, req, res, _next) => {
    const statusCode = err.statusCode || err.status || 500;
    const isProduction = process.env.NODE_ENV === "production";
    const errCode = err.code || err.name || "ERROR";
    const userId = req?.user?.id || req?.user?._id || "anon";

    console.error(
        `[backend:error] ts=${new Date().toISOString()} status=${statusCode} code=${errCode} method=${req?.method || "?"} path=${req?.originalUrl || "?"} userId=${userId} msg=${err.message}`
    );
    if (!isProduction && err.stack) {
        console.error(err.stack);
    }

    res.status(statusCode).json({
        success: false,
        error: statusCode === 500 && isProduction
            ? "Internal server error"
            : err.message || "Internal server error",
        code: errCode,
        ...(isProduction ? {} : { stack: err.stack }),
    });
};
