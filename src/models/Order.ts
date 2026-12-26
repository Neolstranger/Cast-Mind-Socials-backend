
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
            enum: ["pending", "processing", "paid", "failed", "reversed"],
            default: "pending",
        },
        payoutReference: {
            type: String,
            default: null,
        },

        payoutTransferCode: {
            type: String,
            default: null,
        },

        payoutPaidAt: {
            type: Date,
            default: null,
        },

        payoutFailureReason: {
            type: String,
            default: null,
        },
        commissionAmount: {
            type: Number,
            default: 0,
            min: 0,
        },

        sellerEarnings: {
            type: Number,
            default: 0,
            min: 0,
        },

        deliverySubmittedAt: {
            type: Date,
            default: null,
        },

        paymentConfirmedAt: {
            type: Date,
            default: null,
        },

        deliveryDeadline: {
            type: Date,
            default: null,
        },

        sellerEmailStatus: {
            type: String,
            enum: ["pending", "sending", "sent", "failed"],
            default: "pending",
        },

        sellerEmailSentAt: {
            type: Date,
            default: null,
        },

        deliveryEmailStatus: {
            type: String,
            enum: ["pending", "sending", "sent", "failed"],
            default: "pending",
        },

        deliveryEmailSentAt: {
            type: Date,
            default: null,
        },

        buyerConfirmedAt: {
            type: Date,
            default: null,
        },

        completedAt: {
            type: Date,
            default: null,
        },
        disputeReason: {
            type: String,
            default: null,
        },
        disputedAt: {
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
        refundStatus: {
            type: String,
            enum: [
                "none",
                "requested",
                "processing",
                "needs_attention",
                "refunded",
                "failed",
            ],
            default: "none",
        },

        delivery: {
            type: {
                username: {
                    type: String,
                    default: null,
                },
                password: {
                    type: String,
                    default: null,
                },
                recoveryContact: {
                    type: String,
                    default: null,
                },
                instructions: {
                    type: String,
                    default: null,
                },
            },
            default: null,
            select: false,
        },
    },

    { timestamps: true }
);
orderSchema.index(
    { payoutReference: 1 },
    {
        unique: true,
        partialFilterExpression: {
            payoutReference: { $type: "string" },
        },
    }
);

orderSchema.index(
    { refundReference: 1 },
    {
        unique: true,
        partialFilterExpression: {
            refundReference: { $type: "string" },
        },
    }
);
const Order = mongoose.model("Order", orderSchema);

export default Order;
