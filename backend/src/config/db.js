import mongoose from "mongoose";

const DB_NAME = "flowos";

/**
 * Connects to MongoDB Atlas using MONGODB_URI and returns the connection host and database name.
 */
export const connectDB = async () => {
    const mongoUri = process.env.MONGODB_URI;

    if (!mongoUri) {
        console.error("MongoDB connection error: MONGODB_URI is not defined in environment variables.");
        process.exit(1);
    }

    try {
        const conn = await mongoose.connect(mongoUri, {
            dbName: DB_NAME,
        });

        return {
            host: conn.connection.host,
            name: conn.connection.name,
        };
    } catch (error) {
        console.error("MongoDB connection error:", error.message);
        process.exit(1);
    }
};
