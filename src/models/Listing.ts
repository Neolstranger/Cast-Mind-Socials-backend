
import mongoose, { Schema } from "mongoose";

const listingSchema = new Schema(
    {
        title: {
            type: String,
            required: true,
            trim: true,
        },

        description: {
            type: String,
            required: true,
        },

        category: {
            type: String,
            required: true,
            enum: [
                "Instagram",
                "TikTok",
                "YouTube",
                "Facebook",
                "Website",
                "Other",
            ],
        },

        price: {
            type: Number,
            required: true,
            min: 0,
        },

        image: {
            type: String,
            required: true,
        },

        imageHash: {
            type: String,
            required: true,
        },

        seller: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        status: {
            type: String,
            enum: ["available", "sold"],
            default: "available",
        },
        isReserved: {
            type: Boolean,
            default: false,
        },
        reservationExpiresAt: {
            type: Date,
            default: null,
        },
        reservationReference: {
            type: String,
            default: null,
        },
                deliveryMethod: {
            type: String,
            enum: ["automatic", "manual"],
            default: "manual",
        },

        deliveryCredentials: {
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
    {
        timestamps: true,
    }
);

listingSchema.index({ imageHash: 1 }, { unique: true });


listingSchema.index(
    { seller: 1, category: 1, title: 1 },
    { unique: true }
);

const Listing = mongoose.model("Listing", listingSchema);

export default Listing;
