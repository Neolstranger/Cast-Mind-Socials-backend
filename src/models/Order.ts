
import mongoose, { Schema } from "mongoose";

const orderSchema = new Schema(
    {
        buyer: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        seller: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        listing: {
            type: Schema.Types.ObjectId,
            ref: "Listing",
            required: true,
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

        paymentReference: {
            type: String,
            unique: true,
            sparse: true,
        },

        paymentStatus: {
            type: String,
            enum: [
                "pending",
                "success",
                "failed",
                "refund_pending",
                "refunded",
                "refund_failed"
            ],
            default: "pending",
        },
        status: {
            type: String,
            enum: [
                "pending_payment",
                "awaiting_delivery",
                "delivered",
                "completed",
                "disputed",
                "cancelled",
                "refunded",
            ],
            default: "pending_payment",
        },

        payoutStatus: {
            type: String,
            enum: ["pending", "processing", "paid", "failed"],
            default: "pending",
        },

        deliverySubmittedAt: {
            type: Date,
            default: null,
        },

        buyerConfirmedAt: {
            type: Date,
            default: null,
        },

        refundReference: {
            type: String,
            default: null,
        },

        refundReason: {
            type: String,
            default: null,
        },

        refundRequestedAt: {
            type: Date,
            default: null,
        },

        refundProcessedAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true }
);

const Order = mongoose.model("Order", orderSchema);

export default Order;
