
import mongoose, { Schema } from "mongoose";

const withdrawalRequestSchema = new Schema(
    {
        seller: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        order: {
            type: Schema.Types.ObjectId,
            ref: "Order",
            required: true,
            unique: true,
        },

        amount: {
            type: Number,
            required: true,
            min: 1,
        },

        currency: {
            type: String,
            default: "NGN",
        },

        status: {
            type: String,
            enum: [
                "pending",
                "approved",
                "processing",
                "paid",
                "rejected",
                "failed",
                "reversed",
            ],
            default: "pending",
        },

        reviewedBy: {
            type: Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        reviewedAt: {
            type: Date,
            default: null,
        },

        rejectionReason: {
            type: String,
            default: null,
        },

        payoutReference: {
            type: String,
            default: null,
        },

        paidAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true }
);

const WithdrawalRequest = mongoose.model(
    "WithdrawalRequest",
    withdrawalRequestSchema
);

export default WithdrawalRequest;
