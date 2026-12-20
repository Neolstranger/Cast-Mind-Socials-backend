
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
