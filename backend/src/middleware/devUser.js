const DEV_USER_ID = "dev-user-01";

/**
 * Attaches a placeholder user object for pre-auth local development.
 * Replace with real JWT/session verification before production launch.
 */
export const devUser = (req, _res, next) => {
    if (!req.user) {
        req.user = { id: DEV_USER_ID };
    }
    next();
};
