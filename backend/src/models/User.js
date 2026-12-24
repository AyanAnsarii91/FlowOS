import mongoose from "mongoose";

export const ALLOWED_GENDERS = ["", "Male", "Female", "Other", "Prefer not to say"];

const addressSchema = new mongoose.Schema(
    {
        line: { type: String, trim: true, maxlength: 140, default: "" },
        city: { type: String, trim: true, maxlength: 80, default: "" },
        state: { type: String, trim: true, maxlength: 80, default: "" },
        country: { type: String, trim: true, maxlength: 80, default: "" },
        pincode: { type: String, trim: true, maxlength: 16, default: "" },
    },
    { _id: false }
);

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Name is required"],
            trim: true,
            maxlength: [80, "Name must be 80 characters or fewer"],
        },
        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
            lowercase: true,
            trim: true,
            index: true,
        },
        passwordHash: {
            type: String,
            required: [true, "Password hash is required"],
            select: false,
        },
        avatar: {
            data: { type: Buffer, default: null },
            contentType: { type: String, default: null },
        },
        phone: { type: String, trim: true, default: "" },
        dob: { type: String, trim: true, default: "" }, // YYYY-MM-DD
        gender: { type: String, enum: ALLOWED_GENDERS, default: "" },
        city: { type: String, trim: true, default: "" },
        address: { type: addressSchema, default: () => ({}) },
        occupation: { type: String, trim: true, default: "" },
        bio: { type: String, trim: true, maxlength: 300, default: "" },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

/**
 * Returns a safe, client-facing user object including structured address and avatarUrl.
 */
userSchema.methods.toPublicJSON = function toPublicJSON() {
    let avatarUrl = null;
    if (this.avatar?.data && this.avatar?.contentType) {
        avatarUrl = `data:${this.avatar.contentType};base64,${this.avatar.data.toString("base64")}`;
    }

    const addr = this.address || {};
    return {
        id: String(this._id),
        name: this.name,
        email: this.email,
        avatarUrl,
        phone: this.phone || "",
        dob: this.dob || "",
        gender: this.gender || "",
        city: addr.city || this.city || "",
        address: {
            line: addr.line || "",
            city: addr.city || this.city || "",
            state: addr.state || "",
            country: addr.country || "",
            pincode: addr.pincode || "",
        },
        occupation: this.occupation || "",
        bio: this.bio || "",
        createdAt: this.createdAt,
    };
};

export const User = mongoose.model("User", userSchema);
export default User;
