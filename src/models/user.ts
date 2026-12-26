import mongoose, { Schema } from "mongoose";

const userSchema = new Schema(
    {
        name: {
            type: String,
            required: true,

        },

        email: {
            type: String,
            required: true,
            unique: true,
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
        lastActivityAt: {
            type: Date,
            default: Date.now,
        },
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