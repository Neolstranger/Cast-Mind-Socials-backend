
import mongoose, { Schema } from "mongoose";

const userSchema = new Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        password: {
            type: String,
            required: true,
        },

        role: {
            type: String,
            enum: ["buyer", "seller", "admin", "superadmin"],
            default: "buyer",
        },

        isBlocked: {
            type: Boolean,
            default: false,
        },

        // Email verification
        isEmailVerified: {
            type: Boolean,
            default: true,
        },

        emailVerificationToken: {
            type: String,
            default: null,
        },

        emailVerificationExpires: {
            type: Date,
            default: null,
        },

        // Password reset
        passwordResetToken: {
            type: String,
            default: null,
        },

        passwordResetExpires: {
            type: Date,
            default: null,
        },
        passwordChangedAt: {
            type: Date,
            default: null,
        },
        // Session and activity
        lastActivityAt: {
            type: Date,
            default: Date.now,
        },

        // Payout information
        payoutDetails: {
            bankName: {
                type: String,
                default: null,
            },
            bankCode: {
                type: String,
                default: null,
            },
            accountName: {
                type: String,
                default: null,
            },
            recipientCode: {
                type: String,
                default: null,
            },
            accountNumberLast4: {
                type: String,
                default: null,
            },
            isVerified: {
                type: Boolean,
                default: false,
            },
        },
    },
    {
        timestamps: true,
    }
);

const User = mongoose.model("User", userSchema);

export default User;
