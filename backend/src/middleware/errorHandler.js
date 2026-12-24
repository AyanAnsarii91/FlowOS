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
 * Global Express error handling middleware.
 */
export const errorHandler = (err, _req, res, _next) => {
    const statusCode = err.statusCode || err.status || 500;
    const isProduction = process.env.NODE_ENV === "production";

    console.error(`[Error ${statusCode}]`, err.message);

    res.status(statusCode).json({
        success: false,
        error: statusCode === 500 && isProduction
            ? "Internal server error"
            : err.message || "Internal server error",
        ...(isProduction ? {} : { stack: err.stack }),
    });
};
