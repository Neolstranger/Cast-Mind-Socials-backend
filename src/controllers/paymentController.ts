
import type { Request, Response } from "express";
import axios from "axios";
import crypto from "crypto";
import User from "../models/user.js";
import Listing from "../models/Listing.js";
import Order from "../models/Order.js";
import { sendDeliveryEmail, sendSellerOrderEmail, } from "../utils/sendEmail.js";
import { encrypt } from "../utils/encryption.js";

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
};


export const handlePaystackWebhook = async (
    req: Request,
    res: Response
) => {
    console.log("PAYSTACK WEBHOOK RECEIVED");

    try {
        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("Paystack secret key is missing");
        }

        // 1. Verify Paystack webhook signature.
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
        // Handle Paystack refund events.
        if (event.event.startsWith("refund.")) {
            const refundData = event.data;

            const transactionReference = refundData?.transaction_reference;

            if (!transactionReference) {
                console.error("Refund webhook has no transaction reference");
                return res.sendStatus(400);
            }

            const refundOrder = await Order.findOne({
                paymentReference: transactionReference,
            });

            if (!refundOrder) {
                console.error(
                    "No order found for refund transaction:",
                    transactionReference
                );

                return res.sendStatus(200);
            }

            // If Paystack supplies a refund reference, verify it matches ours.
            if (
                !refundData.refund_reference ||
                !refundOrder.refundReference ||
                refundData.refund_reference !== refundOrder.refundReference
            ) {
                console.error("Refund reference missing or mismatch");
                return res.sendStatus(200);
            }
            switch (event.event) {
                case "refund.pending":
                case "refund.processing":
                    if (refundOrder.refundStatus !== "refunded") {
                        refundOrder.refundStatus = "processing";
                        await refundOrder.save();
                    }
                    break;

                case "refund.needs-attention":
                    console.error(
                        "Paystack refund needs additional customer bank details:",
                        refundOrder._id
                    );

                    if (refundOrder.refundStatus !== "refunded") {
                        refundOrder.refundStatus = "needs_attention";
                        await refundOrder.save();
                    }
                    break;

                case "refund.processed":
                    if (refundOrder.refundStatus !== "refunded") {
                        refundOrder.refundStatus = "refunded";
                        refundOrder.status = "refunded";
                        refundOrder.paymentStatus = "refunded";
                        refundOrder.refundProcessedAt = new Date();

                        await refundOrder.save();
                    }
                    break;

                case "refund.failed":
                    if (refundOrder.refundStatus !== "refunded") {
                        refundOrder.refundStatus = "failed";
                        await refundOrder.save();
                    }
                    break;
            }

            return res.sendStatus(200);
        }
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

        // 2. Verify payment directly with Paystack.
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

        // 3. Process the sale only once.
        if (order.paymentStatus !== "success") {
            const listingSold = await Listing.findOneAndUpdate(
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

            if (!listingSold) {
                console.error(
                    "Paid order has no valid reserved listing:",
                    order._id
                );

                return res.sendStatus(500);
            }

            // 4. Record payment confirmation and delivery deadline.
            const confirmedAt = new Date();

            order.paymentStatus = "success";
            order.paymentConfirmedAt = confirmedAt;
            order.status = "awaiting_delivery";
            const commissionAmount = Math.round(order.amount * 0.05);
            const sellerEarnings = order.amount - commissionAmount;

            order.commissionAmount = commissionAmount;
            order.sellerEarnings = sellerEarnings;

            if (listingSold.deliveryMethod === "manual") {
                order.deliveryDeadline = new Date(
                    confirmedAt.getTime() + 24 * 60 * 60 * 1000
                );
            } else {
                order.deliveryDeadline = null;
            }

            await order.save();
        }

        // 5. Notify the seller immediately after payment confirmation.
        await notifySellerNewOrder(order._id.toString());

        // 6. Load the purchased listing and its private credentials.
        const listing = await Listing.findById(order.listing)
            .select("+deliveryCredentials");

        if (!listing) {
            throw new Error("Purchased listing could not be found");
        }


        if (listing.deliveryMethod === "automatic") {
            if (!listing.deliveryCredentials) {
                throw new Error(
                    "Automatic delivery credentials are missing"
                );
            }

            const orderWithDelivery = await Order.findById(order._id)
                .select("+delivery");

            if (!orderWithDelivery) {
                throw new Error("Order could not be found");
            }

            if (!orderWithDelivery.delivery) {
                orderWithDelivery.delivery = listing.deliveryCredentials;
                orderWithDelivery.status = "delivered";
                orderWithDelivery.deliverySubmittedAt = new Date();

                await orderWithDelivery.save();
            }


            await notifyBuyerDelivery(order._id.toString());
        }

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
export const notifyBuyerDelivery = async (orderId: string) => {
    const order = await Order.findById(orderId)
        .select("+delivery")
        .populate("buyer", "name email")
        .populate("listing", "title");
    if (!order) {
        throw new Error("Order not found");
    }

    if (order.paymentStatus !== "success" || !order.delivery) {
        throw new Error("Order is not ready for delivery");
    }

    if (order.deliveryEmailStatus === "sent") {
        return;
    }

    // Atomically claim the email notification.
    const claimedOrder = await Order.findOneAndUpdate(
        {
            _id: orderId,
            deliveryEmailStatus: { $in: ["pending", "failed"] },
        },
        {
            $set: { deliveryEmailStatus: "sending" },
        },
        { new: true }
    )
        .populate("buyer", "name email")
        .populate("listing", "title");

    if (!claimedOrder) {
        return;
    }

    try {
        const buyer = claimedOrder.buyer as any;
        const listing = claimedOrder.listing as any;

        await sendDeliveryEmail({
            buyerEmail: buyer.email,
            buyerName: buyer.name,
            orderId: claimedOrder._id.toString(),
            listingTitle: listing.title,
        });

        await Order.findByIdAndUpdate(orderId, {
            $set: {
                deliveryEmailStatus: "sent",
                deliveryEmailSentAt: new Date(),
            },
        });
    } catch (error) {
        await Order.findByIdAndUpdate(orderId, {
            $set: { deliveryEmailStatus: "failed" },
        });

        throw error;
    }
};

export const submitManualDelivery = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const { orderId } = req.params;
        const {
            username,
            password,
            recoveryContact,
            instructions,
        } = req.body;

        if (!username?.trim() || !password?.trim()) {
            return res.status(400).json({
                message: "Username and password are required",
            });
        }

        const order = await Order.findById(orderId)
            .select("+delivery");

        if (!order) {
            return res.status(404).json({
                message: "Order not found",
            });
        }

        if (order.seller.toString() !== req.user.userId) {
            return res.status(403).json({
                message: "You are not authorized to deliver this order",
            });
        }

        if (order.paymentStatus !== "success") {
            return res.status(400).json({
                message: "This order has not been paid for",
            });
        }

        const listing = await Listing.findById(order.listing);

        if (!listing || listing.deliveryMethod !== "manual") {
            return res.status(400).json({
                message: "This order does not use manual delivery",
            });
        }

        // Save credentials only if they have not already been submitted.
        if (!order.delivery) {
            order.delivery = {
                username: encrypt(username.trim()),
                password: encrypt(password.trim()),
                recoveryContact: recoveryContact?.trim()
                    ? encrypt(recoveryContact.trim())
                    : null,
                instructions: instructions?.trim()
                    ? encrypt(instructions.trim())
                    : null,
            };

            order.status = "delivered";
            order.deliverySubmittedAt = new Date();

            await order.save();
        }

        // Notify the buyer. If email fails, the seller can retry.
        await notifyBuyerDelivery(order._id.toString());

        return res.status(200).json({
            message: "Delivery submitted and buyer notified successfully",
        });

    } catch (error) {
        console.error("MANUAL DELIVERY ERROR:", error);

        return res.status(500).json({
            message: "Delivery was saved, but the buyer notification may have failed. Please retry.",
        });
    }
};

export const notifySellerNewOrder = async (orderId: string) => {
    const order = await Order.findById(orderId)
        .populate("seller", "name email")
        .populate("listing", "title");

    if (!order) {
        throw new Error("Order not found");
    }

    if (order.paymentStatus !== "success") {
        throw new Error("Order payment is not confirmed");
    }

    if (order.sellerEmailStatus === "sent") {
        return;
    }

    const claimedOrder = await Order.findOneAndUpdate(
        {
            _id: orderId,
            sellerEmailStatus: { $in: ["pending", "failed"] },
        },
        {
            $set: {
                sellerEmailStatus: "sending",
            },
        },
        { new: true }
    )
        .populate("seller", "name email")
        .populate("listing", "title");

    if (!claimedOrder) {
        return;
    }

    try {
        const seller = claimedOrder.seller as any;
        const listing = claimedOrder.listing as any;

        await sendSellerOrderEmail({
            sellerEmail: seller.email,
            sellerName: seller.name,
            orderId: claimedOrder._id.toString(),
            listingTitle: listing.title,
            amount: claimedOrder.amount,
            deliveryMethod: claimedOrder.deliveryDeadline
                ? "manual"
                : "automatic",
            deliveryDeadline: claimedOrder.deliveryDeadline ?? null,
        });

        await Order.findByIdAndUpdate(orderId, {
            $set: {
                sellerEmailStatus: "sent",
                sellerEmailSentAt: new Date(),
            },
        });
    } catch (error) {
        await Order.findByIdAndUpdate(orderId, {
            $set: {
                sellerEmailStatus: "failed",
            },
        });

        throw error;
    }
};

export const requestDeliveryRefund = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        const { orderId } = req.params;

        const order = await Order.findById(orderId);

        if (!order) {
            return res.status(404).json({
                message: "Order not found",
            });
        }

        if (order.buyer.toString() !== req.user?.userId) {
            return res.status(403).json({
                message: "You are not authorized to request this refund",
            });
        }

        if (order.paymentStatus !== "success") {
            return res.status(400).json({
                message: "This order has not been successfully paid for",
            });
        }

        if (order.refundStatus !== "none") {
            return res.status(400).json({
                message: "A refund request already exists for this order",
            });
        }

        if (
            order.status === "delivered" ||
            order.status === "disputed" ||
            order.deliverySubmittedAt
        ) {
            return res.status(400).json({
                message: "This order has already been delivered",
            });
        }

        if (!order.deliveryDeadline) {
            return res.status(400).json({
                message: "This order is not eligible for a delivery refund",
            });
        }

        if (new Date() <= order.deliveryDeadline) {
            return res.status(400).json({
                message: "The seller's delivery deadline has not passed",
            });
        }

        order.refundStatus = "requested";
        order.status = "disputed";
        order.refundReason = "Seller failed to deliver within 24 hours";
        order.refundRequestedAt = new Date();

        await order.save();

        return res.status(200).json({
            message: "Refund request submitted successfully. An admin will review it.",
            order,
        });

    } catch (error) {
        console.error("Refund request error:", error);

        return res.status(500).json({
            message: "Failed to submit refund request",
        });
    }
};
export const getRefundRequests = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        if (!["admin", "superadmin"].includes(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can view refund requests",
            });
        }

        const orders = await Order.find({ refundStatus: "requested" })
            .populate("buyer", "name email")
            .populate("seller", "name email")
            .populate("listing", "title category price image")
            .sort({ refundRequestedAt: -1 });

        return res.status(200).json({
            message: "Refund requests retrieved successfully",
            orders,
        });

    } catch (error) {
        console.error("GET REFUND REQUESTS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve refund requests",
        });
    }
};
export const approveRefund = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        if (!["admin", "superadmin"].includes(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can approve refunds",
            });
        }

        const { orderId } = req.params;
        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("PAYSTACK_SECRET_KEY is not configured");
        }

        // Find the refund request.
        const existingOrder = await Order.findById(orderId);

        if (!existingOrder) {
            return res.status(404).json({
                message: "Order not found",
            });
        }

        if (
            existingOrder.paymentStatus !== "success" ||
            !existingOrder.paymentReference
        ) {
            return res.status(400).json({
                message: "This order is not eligible for a refund",
            });
        }

        // Only claim a new request once.
        let order = existingOrder;

        if (existingOrder.refundStatus === "requested") {
            const claimedOrder = await Order.findOneAndUpdate(
                {
                    _id: orderId,
                    refundStatus: "requested",
                    paymentStatus: "success",
                    refundReference: null,
                },
                {
                    $set: {
                        refundStatus: "processing",
                        refundReference: `CMSREF-${crypto.randomUUID()}`,
                    },
                },
                { new: true }
            );

            if (!claimedOrder) {
                return res.status(409).json({
                    message: "Another admin is already processing this refund",
                });
            }

            order = claimedOrder;
        } else if (
            existingOrder.refundStatus !== "processing" ||
            !existingOrder.refundReference
        ) {
            return res.status(409).json({
                message: "This refund cannot be processed in its current state",
            });
        }

        const refundReference = order.refundReference!;

        // Check whether Paystack already has this refund.
        const checkExistingRefund = async () => {
            const result = await axios.get(
                "https://api.paystack.co/refund",
                {
                    params: {
                        reference: refundReference,
                    },
                    headers: {
                        Authorization: `Bearer ${secretKey}`,
                    },
                }
            );

            return result.data.data;
        };

        let refunds: any[] = [];

        try {
            refunds = await checkExistingRefund();
        } catch (error: any) {
            console.error(
                "PAYSTACK REFUND LOOKUP ERROR:",
                error.response?.data || error.message
            );

            return res.status(503).json({
                message: "Unable to verify whether this refund already exists. No new refund was submitted. Please try again later.",
                refundReference,
            });
        }

        // If the refund already exists, do not create another one.
        if (Array.isArray(refunds) && refunds.length > 0) {
            return res.status(200).json({
                message: "Existing Paystack refund found. Awaiting webhook confirmation.",
                refundReference,
                refund: refunds[0],
            });
        }

        // Submit the refund using the same reference.
        try {
            const response = await axios.post(
                "https://api.paystack.co/refund",
                {
                    transaction: order.paymentReference,
                    reference: refundReference,
                    customer_note: "Refund for undelivered order",
                    merchant_note: `Castmind Socials order ${order._id}`,
                },
                {
                    headers: {
                        Authorization: `Bearer ${secretKey}`,
                        "Content-Type": "application/json",
                    },
                }
            );

            if (!response.data.status) {
                throw new Error("Paystack rejected the refund request");
            }

            return res.status(200).json({
                message: "Refund submitted to Paystack. Awaiting processing.",
                refundReference,
                refund: response.data.data,
            });

        } catch (error: any) {
            console.error(
                "PAYSTACK REFUND SUBMISSION ERROR:",
                error.response?.data || error.message
            );


            return res.status(202).json({
                message: "Refund submission could not be confirmed. The order remains processing. Check Paystack before taking further action.",
                refundReference,
            });
        }

    } catch (error: any) {
        console.error(
            "APPROVE REFUND ERROR:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            message: "Unable to process refund approval",
        });
    }
}; export const reconcileRefund = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        if (!["admin", "superadmin"].includes(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can check refund status",
            });
        }

        const { orderId } = req.params;

        const order = await Order.findById(orderId);

        if (!order || !order.refundReference) {
            return res.status(404).json({
                message: "Refund record not found",
            });
        }

        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("Paystack secret key is missing");
        }

        const response = await axios.get(
            "https://api.paystack.co/refund",
            {
                params: {
                    reference: order.refundReference,
                },
                headers: {
                    Authorization: `Bearer ${secretKey}`,
                },
            }
        );

        const refunds = response.data.data;

        const refund = Array.isArray(refunds)
            ? refunds.find(
                (item: any) => item.reference === order.refundReference
            )
            : null;

        if (!refund) {
            return res.status(404).json({
                message: "No matching refund found on Paystack",
            });
        }

        if (refund.status === "processed") {
            order.refundStatus = "refunded";
            order.status = "refunded";
            order.paymentStatus = "refunded";
            order.refundProcessedAt = new Date();


        } else if (refund.status === "failed") {
            order.refundStatus = "failed";

        } else if (refund.status === "needs-attention") {
            order.refundStatus = "needs_attention";

        } else {
            order.refundStatus = "processing";
        }

        await order.save();

        return res.status(200).json({
            message: "Refund status synchronized successfully",
            refundStatus: order.refundStatus,
            paystackStatus: refund.status,
        });

    } catch (error: any) {
        console.error(
            "REFUND RECONCILIATION ERROR:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            message: "Unable to synchronize refund status",
        });
    }
};

export const getBuyerOrders = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const orders = await Order.find({
            buyer: req.user.userId,
            paymentStatus: "success",
        })
            .populate("listing", "title category price image deliveryMethod")
            .populate("seller", "name email")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Buyer orders retrieved successfully",
            orders,
        });

    } catch (error) {
        console.error("GET BUYER ORDERS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve your orders",
        });
    }
};
export const getPaystackBanks = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("Paystack secret key is missing");
        }

        const response = await axios.get(
            "https://api.paystack.co/bank",
            {
                params: {
                    country: "nigeria",
                    currency: "NGN",
                    perPage: 100,
                },
                headers: {
                    Authorization: `Bearer ${secretKey}`,
                },
            }
        );

        return res.status(200).json({
            message: "Banks retrieved successfully",
            banks: response.data.data,
        });

    } catch (error: any) {
        console.error(
            "GET PAYSTACK BANKS ERROR:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            message: "Unable to retrieve banks",
        });
    }
};
export const resolveBankAccount = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const { accountNumber, bankCode } = req.body;

        if (!/^\d{10}$/.test(accountNumber || "")) {
            return res.status(400).json({
                message: "Enter a valid 10-digit account number",
            });
        }

        if (!bankCode) {
            return res.status(400).json({
                message: "Bank code is required",
            });
        }

        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("Paystack secret key is missing");
        }

        const response = await axios.get(
            "https://api.paystack.co/bank/resolve",
            {
                params: {
                    account_number: accountNumber,
                    bank_code: bankCode,
                },
                headers: {
                    Authorization: `Bearer ${secretKey}`,
                },
            }
        );

        return res.status(200).json({
            message: "Bank account verified successfully",
            accountName: response.data.data.account_name,
            accountNumber: response.data.data.account_number,
        });

    } catch (error: any) {
        console.error(
            "BANK ACCOUNT RESOLUTION ERROR:",
            error.response?.data || error.message
        );

        return res.status(400).json({
            message: "Unable to verify this bank account. Check the details and try again.",
        });
    }
};
export const createSellerRecipient = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        if (req.user.role === "buyer") {
            return res.status(403).json({
                message: "Buyers cannot register payout accounts",
            });
        }

        const { accountNumber, bankCode, bankName } = req.body;

        if (!/^\d{10}$/.test(accountNumber || "") || !bankCode) {
            return res.status(400).json({
                message: "Valid account number and bank code are required",
            });
        }

        const seller = await User.findById(req.user.userId);

        if (!seller) {
            return res.status(404).json({
                message: "Seller account not found",
            });
        }

        if (seller.get("payoutDetails.recipientCode")) {
            return res.status(409).json({
                message: "A payout account is already registered",
            });
        }

        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("Paystack secret key is missing");
        }

        // Verify the bank account directly with Paystack.
        const verification = await axios.get(
            "https://api.paystack.co/bank/resolve",
            {
                params: {
                    account_number: accountNumber,
                    bank_code: bankCode,
                },
                headers: {
                    Authorization: `Bearer ${secretKey}`,
                },
            }
        );

        const accountName = verification.data.data.account_name;

        // Register the verified account as a Paystack recipient.
        const recipientResponse = await axios.post(
            "https://api.paystack.co/transferrecipient",
            {
                type: "nuban",
                name: accountName,
                account_number: accountNumber,
                bank_code: bankCode,
                currency: "NGN",
            },
            {
                headers: {
                    Authorization: `Bearer ${secretKey}`,
                    "Content-Type": "application/json",
                },
            }
        );

        const recipientCode =
            recipientResponse.data.data.recipient_code;

        if (!recipientCode) {
            throw new Error("Paystack did not return a recipient code");
        }

        // Save only the recipient code and masked account details.
        seller.set("payoutDetails", {
            bankName: bankName || null,
            bankCode,
            accountName,
            recipientCode,
            accountNumberLast4: accountNumber.slice(-4),
            isVerified: true,
        });

        await seller.save();

        return res.status(200).json({
            message: "Payout account registered successfully",
            payoutDetails: {
                bankName: bankName || null,
                accountName,
                accountNumberLast4: accountNumber.slice(-4),
                isVerified: true,
            },
        });

    } catch (error: any) {
        console.error(
            "CREATE SELLER RECIPIENT ERROR:",
            error.response?.data || error.message
        );

        return res.status(400).json({
            message: "Unable to register payout account. Please check the bank details and try again.",
        });
    }
};

export const confirmOrder = async (req: AuthRequest, res: Response) => {
    try {
        if (req.user?.role !== "buyer") {
            return res.status(403).json({
                message: "Only buyers can confirm orders",
            });
        }

        const confirmedAt = new Date();

        const order = await Order.findOneAndUpdate(
            {
                _id: req.params.orderId,
                buyer: req.user.userId,
                paymentStatus: "success",
                status: "delivered",
                refundStatus: "none",
                deliverySubmittedAt: { $ne: null },
                buyerConfirmedAt: null,
            },
            {
                $set: {
                    buyerConfirmedAt: confirmedAt,
                    completedAt: confirmedAt,
                    status: "completed",
                },
            },
            { new: true }
        );

        if (!order) {
            return res.status(400).json({
                message: "Order cannot be confirmed. It may not be delivered, may already be completed, or may have a dispute.",
            });
        }

        return res.status(200).json({
            message: "Order confirmed successfully",
            order,
        });
    } catch (error) {
        console.error("Confirm order error:", error);

        return res.status(500).json({
            message: "Failed to confirm order",
        });
    }
};

export const reportOrderProblem = async (req: AuthRequest, res: Response) => {
    try {
        if (req.user?.role !== "buyer") {
            return res.status(403).json({
                message: "Only buyers can report an order problem",
            });
        }

        const { reason } = req.body;

        if (!reason || typeof reason !== "string" || !reason.trim()) {
            return res.status(400).json({
                message: "Please provide a reason for the dispute",
            });
        }

        const disputedAt = new Date();
        const sixHoursAgo = new Date(
            disputedAt.getTime() - 6 * 60 * 60 * 1000
        );

        const order = await Order.findOneAndUpdate(
            {
                _id: req.params.orderId,
                buyer: req.user.userId,
                paymentStatus: "success",
                status: "delivered",
                refundStatus: "none",
                deliverySubmittedAt: { $gte: sixHoursAgo, $lte: disputedAt },
                buyerConfirmedAt: null,
            },
            {
                $set: {
                    status: "disputed",
                    disputeReason: reason.trim(),
                    disputedAt,
                },
            },
            { new: true }
        );

        if (!order) {
            return res.status(400).json({
                message: "This order cannot be disputed. The review period may have expired, or the order may already be completed or disputed.",
            });
        }

        return res.status(200).json({
            message: "Problem reported successfully. Your order is now under review.",
            order,
        });
    } catch (error) {
        console.error("Report order problem error:", error);

        return res.status(500).json({
            message: "Failed to report order problem",
        });
    }
};

export const autoCompleteOrders = async (req: Request, res: Response) => {
    try {
        const cronSecret = process.env.ORDER_AUTOCOMPLETE_SECRET;

        if (
            !cronSecret ||
            req.headers["x-cron-secret"] !== cronSecret
        ) {
            return res.status(401).json({
                message: "Unauthorized",
            });
        }

        const sixHoursAgo = new Date(
            Date.now() - 6 * 60 * 60 * 1000
        );

        const result = await Order.updateMany(
            {
                paymentStatus: "success",
                status: "delivered",
                refundStatus: "none",
                buyerConfirmedAt: null,
                deliverySubmittedAt: {
                    $type: "date",
                    $lte: sixHoursAgo,
                },
            },
            {
                $set: {
                    status: "completed",
                    completedAt: new Date(),
                },
            }
        );

        return res.status(200).json({
            message: "Automatic order completion check finished",
            completedOrders: result.modifiedCount,
        });
    } catch (error) {
        console.error("Automatic order completion error:", error);

        return res.status(500).json({
            message: "Failed to complete eligible orders",
        });
    }
};
