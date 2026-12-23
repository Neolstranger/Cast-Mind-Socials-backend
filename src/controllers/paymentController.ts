
import type { Request, Response } from "express";
import axios from "axios";
import crypto from "crypto";

import User from "../models/user.js";
import Listing from "../models/Listing.js";
import Order from "../models/Order.js";

interface AuthRequest extends Request {
    user?: {
        userId: string;
        role: string;
    };
}

export const initializePayment = async (
    req: AuthRequest,
    res: Response
) => {
    let reservedListingId: string | null = null;
    let createdOrderId: string | null = null;
    let reservationReference: string | null = null;

    try {
        const { listingId } = req.body;

        if (!req.user) {
            return res.status(401).json({ message: "Please log in first" });
        }

        if (!listingId) {
            return res.status(400).json({ message: "Listing ID is required" });
        }

        const buyer = await User.findById(req.user.userId);

        if (!buyer) {
            return res.status(404).json({ message: "Buyer account not found" });
        }

        const listing = await Listing.findById(listingId);

        if (!listing) {
            return res.status(404).json({ message: "Listing not found" });
        }

        if (listing.seller.toString() === buyer._id.toString()) {
            return res.status(400).json({
                message: "You cannot purchase your own listing",
            });
        }

        if (!Number.isFinite(listing.price) || listing.price <= 0) {
            return res.status(400).json({ message: "Invalid listing price" });
        }

        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("Paystack secret key is missing");
        }

        const reference = `CMS-${crypto.randomUUID()}`;
        reservationReference = reference;

        const now = new Date();

        const reservedListing = await Listing.findOneAndUpdate(
            {
                _id: listingId,
                status: "available",
                $or: [
                    { isReserved: { $ne: true } },
                    { reservationExpiresAt: { $lte: now } },
                ],
            },
            {
                $set: {
                    isReserved: true,
                    reservationExpiresAt: new Date(
                        Date.now() + 30 * 60 * 1000
                    ),
                    reservationReference: reference,
                },
            },
            { returnDocument: "after" }
        );

        if (!reservedListing) {
            return res.status(409).json({
                message: "This listing is no longer available",
            });
        }

        reservedListingId = reservedListing._id.toString();

        const amount = Math.round(reservedListing.price * 100);

        const order = await Order.create({
            buyer: buyer._id,
            seller: reservedListing.seller,
            listing: reservedListing._id,
            amount,
            currency: "NGN",
            paymentReference: reference,
            paymentStatus: "pending",
            status: "pending_payment",
        });

        createdOrderId = order._id.toString();

        const paystackResponse = await axios.post(
            "https://api.paystack.co/transaction/initialize",
            {
                email: buyer.email,
                amount,
                currency: "NGN",
                reference,
                callback_url: `${process.env.FRONTEND_URL}/payment/callback`,
                metadata: {
                    orderId: order._id.toString(),
                },
            },
            {
                headers: {
                    Authorization: `Bearer ${secretKey}`,
                    "Content-Type": "application/json",
                },
            }
        );

        return res.status(200).json({
            message: "Payment initialized successfully",
            authorizationUrl:
                paystackResponse.data.data.authorization_url,
            reference,
            orderId: order._id,
        });

    } catch (error) {
        if (createdOrderId) {
            await Order.findByIdAndDelete(createdOrderId);
        }

        if (reservedListingId && reservationReference) {
            await Listing.findOneAndUpdate(
                {
                    _id: reservedListingId,
                    reservationReference,
                },
                {
                    $set: {
                        isReserved: false,
                        reservationExpiresAt: null,
                        reservationReference: null,
                    },
                }
            );
        }

        if (axios.isAxiosError(error)) {
            console.error("PAYSTACK ERROR:", error.response?.data);
        } else {
            console.error("PAYMENT ERROR:", error);
        }

        return res.status(500).json({
            message: "Unable to initialize payment",
        });
    }
}; export const handlePaystackWebhook = async (
    req: Request,
    res: Response
) => {
    console.log("PAYSTACK WEBHOOK RECEIVED");
    console.log("Webhook content type:", req.headers["content-type"]);
    console.log("Webhook signature present:", !!req.headers["x-paystack-signature"]);
    try {
        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("Paystack secret key is missing");
        }

        const signature = req.headers["x-paystack-signature"];

        if (!signature || typeof signature !== "string") {
            return res.sendStatus(401);
        }

        const expectedSignature = crypto
            .createHmac("sha512", secretKey)
            .update(req.body)
            .digest("hex");

        const signatureBuffer = Buffer.from(signature, "hex");
        const expectedBuffer = Buffer.from(expectedSignature, "hex");

        if (
            signatureBuffer.length !== expectedBuffer.length ||
            !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
        ) {
            return res.sendStatus(401);
        }

        const event = JSON.parse(req.body.toString());

        if (event.event !== "charge.success") {
            return res.sendStatus(200);
        }

        const reference = event.data?.reference;

        if (!reference) {
            return res.sendStatus(400);
        }

        const order = await Order.findOne({
            paymentReference: reference,
        });

        if (!order) {
            return res.sendStatus(404);
        }

        if (order.paymentStatus === "success") {
            return res.sendStatus(200);
        }

        // Verify the transaction directly with Paystack.
        const verification = await axios.get(
            `https://api.paystack.co/transaction/verify/${reference}`,
            {
                headers: {
                    Authorization: `Bearer ${secretKey}`,
                },
            }
        );

        const transaction = verification.data.data;

        if (
            transaction.status !== "success" ||
            transaction.reference !== reference ||
            transaction.amount !== order.amount ||
            transaction.currency !== order.currency
        ) {
            return res.sendStatus(400);
        }

        // Confirm that this order's listing is still reserved.
        const listing = await Listing.findOneAndUpdate(
            {
                _id: order.listing,
                isReserved: true,
                reservationReference: reference,
                reservationExpiresAt: { $gt: new Date() },
                status: "available",
            },
            {
                $set: {
                    status: "sold",
                    isReserved: false,
                    reservationExpiresAt: null,
                    reservationReference: null,
                },
            },
            { returnDocument: "after" }
        );
        if (!listing) {
            console.error("Paid order has no valid reserved listing:", order._id);
            return res.sendStatus(500);
        }

        order.paymentStatus = "success";
        order.status = "awaiting_delivery";

        await order.save();

        return res.sendStatus(200);

    } catch (error) {
        console.error("PAYSTACK WEBHOOK ERROR:", error);
        return res.sendStatus(500);
    }
};

export const getSellerOrders = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const allowedRoles = ["seller", "admin", "superadmin"];

        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                message: "You are not authorized to access these orders",
            });
        }

        const orders = await Order.find({
            seller: req.user.userId,
            paymentStatus: "success",
        })
            .populate("listing", "title category price image")
            .populate("buyer", "name email")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Seller orders retrieved successfully",
            orders,
        });

    } catch (error) {
        console.error("GET SELLER ORDERS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve seller orders",
        });
    }
};
