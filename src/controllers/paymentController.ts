import mongoose from "mongoose";
import type { Request, Response } from "express";
import axios from "axios";
import crypto from "crypto";
import User from "../models/user.js";
import Listing from "../models/Listing.js";
import Order from "../models/Order.js";
import {
    sendDeliveryEmail,
    sendSellerOrderEmail,
} from "../utils/sendEmail.js";
import { decrypt, encrypt } from "../utils/encryption.js";

interface AuthRequest extends Request {
    user?: {
        userId: string;
        role: string;
    };
}

const SIX_HOURS = 6 * 60 * 60 * 1000;
const DELIVERY_PERIOD = 24 * 60 * 60 * 1000;
const COMMISSION_RATE = 0.05;

const isAdmin = (role?: string) =>
    role === "admin" || role === "superadmin";

const getPaystackHeaders = () => {
    const secretKey = process.env.PAYSTACK_SECRET_KEY;

    if (!secretKey) {
        throw new Error("PAYSTACK_SECRET_KEY is not configured");
    }

    return {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
    };
};

/* =========================================================
   1. INITIALIZE PAYMENT

   All authenticated roles can buy:
   buyer, seller, admin and superadmin.

   Users cannot buy their own listings.
========================================================= */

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
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        if (!listingId) {
            return res.status(400).json({
                message: "Listing ID is required",
            });
        }

        const buyer = await User.findById(req.user.userId);

        if (!buyer) {
            return res.status(404).json({
                message: "User account not found",
            });
        }

        const listing = await Listing.findById(listingId);

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found",
            });
        }

        if (listing.seller.toString() === buyer._id.toString()) {
            return res.status(400).json({
                message: "You cannot purchase your own listing",
            });
        }

        if (
            !Number.isFinite(listing.price) ||
            listing.price <= 0
        ) {
            return res.status(400).json({
                message: "Invalid listing price",
            });
        }

        const reference = `CMS-${crypto.randomUUID()}`;
        reservationReference = reference;

        const now = new Date();

        // Atomically reserve the listing.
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
                        now.getTime() + 30 * 60 * 1000
                    ),
                    reservationReference: reference,
                },
            },
            { new: true }
        );

        if (!reservedListing) {
            return res.status(409).json({
                message: "This listing is no longer available",
            });
        }

        reservedListingId = reservedListing._id.toString();

        // Listing price is stored in naira.
        // Paystack expects kobo.
        const amount = Math.round(reservedListing.price * 100);

        if (!Number.isSafeInteger(amount) || amount <= 0) {
            throw new Error("Invalid payment amount");
        }

        const order = await Order.create({
            buyer: buyer._id,
            seller: reservedListing.seller,
            listing: reservedListing._id,
            amount,
            currency: "NGN",
            paymentReference: reference,
            paymentStatus: "pending",
            status: "pending_payment",
            payoutStatus: "pending",
            refundStatus: "none",
        });

        createdOrderId = order._id.toString();

        const response = await axios.post(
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
                headers: getPaystackHeaders(),
                timeout: 20000,
            }
        );

        if (
            !response.data?.status ||
            !response.data?.data?.authorization_url
        ) {
            throw new Error(
                "Paystack did not return a valid authorization URL"
            );
        }

        return res.status(200).json({
            message: "Payment initialized successfully",
            authorizationUrl:
                response.data.data.authorization_url,
            reference,
            orderId: order._id,
        });

    } catch (error: any) {
        console.error(
            "PAYMENT INITIALIZATION ERROR:",
            error.response?.data || error.message
        );


        if (createdOrderId) {
            return res.status(202).json({
                message:
                    "Payment initialization could not be confirmed. Please contact support before attempting another payment.",
                orderId: createdOrderId,
                reference: reservationReference,
            });
        }

        // If no order was created, release our reservation.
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

        return res.status(500).json({
            message: "Unable to initialize payment",
        });
    }
};

export const verifyCustomerPayment = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        const userId = req.user?.userId;
        const { reference } = req.body;

        if (!userId) {
            return res.status(401).json({
                message: "Unauthorized",
            });
        }

        if (!reference) {
            return res.status(400).json({
                message: "Payment reference is required",
            });
        }

        const order = await Order.findOne({
            paymentReference: reference,
            buyer: userId,
        });

        if (!order) {
            return res.status(404).json({
                message: "Order not found",
            });
        }

        if (
            order.paymentStatus === "success" &&
            ["awaiting_delivery", "delivered", "completed", "disputed"].includes(order.status)
        ) {
            return res.status(200).json({
                success: true,
                message: "Payment successful",
                orderId: order._id,
            });
        }

        const response = await axios.get(
            `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
            {
                headers: getPaystackHeaders(),
            }
        );

        const payment = response.data.data;

        if (
            payment.status !== "success" ||
            payment.reference !== reference ||
            payment.amount !== Math.round(Number(order.amount) * 100) ||
            payment.currency !== "NGN"
        ) {
            return res.status(400).json({
                message: "Payment has not been confirmed",
            });
        }

        return res.status(202).json({
            pending: true,
            message: "Payment received. Waiting for order confirmation.",
        });

    } catch (error) {
        console.error("PAYMENT VERIFICATION ERROR:", error);

        return res.status(500).json({
            message: "Unable to verify payment",
        });
    }
};

export const handlePaystackWebhook = async (
    req: Request,
    res: Response
) => {
    try {
        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("PAYSTACK_SECRET_KEY is missing");
        }

        const signature = req.headers["x-paystack-signature"];

        if (
            !signature ||
            typeof signature !== "string" ||
            !Buffer.isBuffer(req.body)
        ) {
            return res.sendStatus(401);
        }

        const expectedSignature = crypto
            .createHmac("sha512", secretKey)
            .update(req.body)
            .digest("hex");

        const signatureBuffer = Buffer.from(signature, "hex");
        const expectedBuffer = Buffer.from(
            expectedSignature,
            "hex"
        );

        if (
            signatureBuffer.length !== expectedBuffer.length ||
            !crypto.timingSafeEqual(
                signatureBuffer,
                expectedBuffer
            )
        ) {
            return res.sendStatus(401);
        }

        const event = JSON.parse(req.body.toString());

        if (
            !event ||
            typeof event.event !== "string" ||
            !event.data
        ) {
            return res.sendStatus(400);
        }


        /* -----------------------------------------------
           REFUND WEBHOOK EVENTS
        ----------------------------------------------- */

        if (event.event.startsWith("refund.")) {
            const refundData = event.data;

            const transactionReference =
                refundData?.transaction_reference;

            if (!transactionReference) {
                return res.sendStatus(400);
            }

            const order = await Order.findOne({
                paymentReference: transactionReference,
            });

            if (!order) {
                console.error(
                    "Refund order not found:",
                    transactionReference
                );

                return res.sendStatus(200);
            }

            if (
                !refundData.refund_reference ||
                !order.refundReference ||
                refundData.refund_reference !==
                order.refundReference
            ) {
                console.error(
                    "Refund reference mismatch:",
                    transactionReference
                );

                return res.sendStatus(200);
            }

            // Never move a completed refund backwards.
            if (order.refundStatus === "refunded") {
                return res.sendStatus(200);
            }

            switch (event.event) {
                case "refund.pending":
                case "refund.processing":
                    order.refundStatus = "processing";
                    await order.save();
                    break;

                case "refund.needs-attention":
                    order.refundStatus = "needs_attention";
                    await order.save();
                    break;

                case "refund.processed":
                    order.refundStatus = "refunded";
                    order.status = "refunded";
                    order.paymentStatus = "refunded";
                    order.refundProcessedAt = new Date();

                    await order.save();
                    break;

                case "refund.failed":
                    order.refundStatus = "failed";
                    await order.save();
                    break;
            }

            return res.sendStatus(200);
        }


        /* -----------------------------------------------
           TRANSFER WEBHOOK EVENTS
        ----------------------------------------------- */

        if (
            event.event === "transfer.success" ||
            event.event === "transfer.failed" ||
            event.event === "transfer.reversed"
        ) {
            const transfer = event.data;
            const transferReference = transfer?.reference;

            if (!transferReference) {
                return res.sendStatus(400);
            }

            const order = await Order.findOne({
                payoutReference: transferReference,
            });

            if (!order) {
                console.error(
                    "Payout order not found:",
                    transferReference
                );

                return res.sendStatus(200);
            }

            const seller = await User.findById(order.seller);

            if (!seller) {
                console.error(
                    "Payout seller not found:",
                    transferReference
                );

                return res.sendStatus(200);
            }

            const payoutDetails = seller.get("payoutDetails");

            if (
                !payoutDetails?.recipientCode ||
                transfer.recipient?.recipient_code !==
                payoutDetails.recipientCode
            ) {
                console.error(
                    "Payout recipient mismatch:",
                    transferReference
                );

                return res.sendStatus(400);
            }

            if (
                transfer.reference !== order.payoutReference ||
                transfer.amount !== order.sellerEarnings ||
                transfer.currency !== order.currency
            ) {
                console.error(
                    "Payout details mismatch:",
                    transferReference
                );

                return res.sendStatus(400);
            }

            // Paystack says the transfer succeeded.
            if (event.event === "transfer.success") {
                await Order.findOneAndUpdate(
                    {
                        _id: order._id,
                        payoutReference: transferReference,
                        payoutStatus: {
                            $in: ["processing", "failed"],
                        },
                    },
                    {
                        $set: {
                            payoutStatus: "paid",
                            payoutPaidAt: new Date(),
                            payoutFailureReason: null,
                            ...(transfer.transfer_code
                                ? {
                                    payoutTransferCode:
                                        transfer.transfer_code,
                                }
                                : {}),
                        },
                    }
                );
            }

            // Paystack says the transfer failed.
            if (event.event === "transfer.failed") {
                await Order.findOneAndUpdate(
                    {
                        _id: order._id,
                        payoutReference: transferReference,
                        payoutStatus: "processing",
                    },
                    {
                        $set: {
                            payoutStatus: "failed",
                            payoutFailureReason:
                                transfer.reason ||
                                "Paystack transfer failed",
                        },
                    }
                );
            }

            // Paystack reversed a previously successful transfer.
            if (event.event === "transfer.reversed") {
                await Order.findOneAndUpdate(
                    {
                        _id: order._id,
                        payoutReference: transferReference,
                        payoutStatus: {
                            $in: ["processing", "paid"],
                        },
                    },
                    {
                        $set: {
                            payoutStatus: "reversed",
                            payoutFailureReason:
                                transfer.reason ||
                                "Paystack transfer was reversed",
                        },
                    }
                );
            }

            return res.sendStatus(200);
        }




        /* -----------------------------------------------
           CUSTOMER PAYMENT WEBHOOK
        ----------------------------------------------- */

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
            console.error("Payment order not found:", reference);
            return res.sendStatus(404);
        }

        // Verify the payment directly with Paystack.
        const verification = await axios.get(
            `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
            {
                headers: getPaystackHeaders(),
                timeout: 20000,
            }
        );

        const transaction = verification.data?.data;

        if (
            !verification.data?.status ||
            !transaction ||
            transaction.status !== "success" ||
            transaction.reference !== reference ||
            transaction.amount !== order.amount ||
            transaction.currency !== order.currency
        ) {
            console.error("Payment verification failed:", reference);
            return res.sendStatus(400);
        }

        // Avoid processing the same successful payment twice.
        if (order.paymentStatus === "success") {
            return res.sendStatus(200);
        }

        let processedOrder: any = null;
        let automaticDelivery = false;
        let alreadyProcessed = false;

        const session = await mongoose.startSession();

        try {
            await session.withTransaction(async () => {

                // Re-check the order inside the transaction.
                const currentOrder = await Order.findById(
                    order._id
                ).session(session);

                if (!currentOrder) {
                    throw new Error("Order no longer exists");
                }

                // Another webhook may have processed it.
                if (currentOrder.paymentStatus === "success") {
                    alreadyProcessed = true;
                    return;
                }

                if (
                    currentOrder.paymentStatus !== "pending" ||
                    currentOrder.status !== "pending_payment"
                ) {
                    throw new Error(
                        "Order is not in a payable state"
                    );
                }

                // Load the listing and its credentials when necessary.
                const listingQuery = Listing.findById(
                    currentOrder.listing
                );

                const listingForSale =
                    await listingQuery
                        .select("+deliveryCredentials")
                        .session(session);

                if (!listingForSale) {
                    throw new Error(
                        "Listing not found for paid order"
                    );
                }

                if (
                    listingForSale.deliveryMethod === "automatic"
                ) {
                    const credentials =
                        listingForSale.deliveryCredentials;

                    if (
                        !credentials?.username ||
                        !credentials?.password
                    ) {
                        throw new Error(
                            "Automatic delivery credentials are missing"
                        );
                    }

                    automaticDelivery = true;
                }

                // Convert the reserved listing into a sold listing.
                // This must match the reservation created at checkout.
                const listingSold = await Listing.findOneAndUpdate(
                    {
                        _id: currentOrder.listing,
                        status: "available",
                        isReserved: true,
                        reservationReference: reference,
                    },
                    {
                        $set: {
                            status: "sold",
                            isReserved: false,
                            reservationExpiresAt: null,
                            reservationReference: null,
                        },
                    },
                    {
                        new: true,
                        session,
                    }
                );

                if (!listingSold) {
                    throw new Error(
                        "Listing reservation could not be confirmed. Payment requires reconciliation."
                    );
                }

                const now = new Date();

                const commissionAmount = Math.round(
                    currentOrder.amount * COMMISSION_RATE
                );

                const orderUpdate: any = {
                    paymentStatus: "success",
                    paymentConfirmedAt: now,
                    status: automaticDelivery
                        ? "delivered"
                        : "awaiting_delivery",
                    commissionAmount,
                    sellerEarnings:
                        currentOrder.amount - commissionAmount,
                    deliveryDeadline: new Date(
                        now.getTime() + DELIVERY_PERIOD
                    ),
                };

                // Prepare automatic delivery securely.
                if (automaticDelivery) {
                    const credentials =
                        listingForSale.deliveryCredentials;

                    if (
                        !credentials?.username ||
                        !credentials.password
                    ) {
                        throw new Error(
                            "Automatic delivery credentials are missing"
                        );
                    }

                    orderUpdate.delivery = {
                        username: encrypt(
                            decrypt(credentials.username)
                        ),
                        password: encrypt(
                            decrypt(credentials.password)
                        ),
                        recoveryContact:
                            credentials.recoveryContact
                                ? encrypt(
                                    decrypt(
                                        credentials.recoveryContact
                                    )
                                )
                                : null,
                        instructions:
                            credentials.instructions
                                ? encrypt(
                                    decrypt(
                                        credentials.instructions
                                    )
                                )
                                : null,
                    };

                    orderUpdate.deliverySubmittedAt = now;
                }

                // Mark the order paid only after the listing sale
                // has succeeded inside this same transaction.
                processedOrder = await Order.findOneAndUpdate(
                    {
                        _id: currentOrder._id,
                        paymentStatus: "pending",
                        status: "pending_payment",
                    },
                    {
                        $set: orderUpdate,
                    },
                    {
                        new: true,
                        session,
                    }
                );

                if (!processedOrder) {
                    throw new Error(
                        "Unable to update paid order"
                    );
                }
            });

        } finally {
            await session.endSession();
        }

        if (alreadyProcessed) {
            return res.sendStatus(200);
        }

        if (!processedOrder) {
            throw new Error(
                "Payment transaction completed without an updated order"
            );
        }

        // Notifications happen only after the transaction commits.
        // Email failures must not undo a successful payment.
        try {
            await notifySellerNewOrder(
                processedOrder._id.toString()
            );
        } catch (notificationError) {
            console.error(
                "SELLER ORDER NOTIFICATION FAILED:",
                notificationError
            );
        }

        if (automaticDelivery) {
            try {
                await notifyBuyerDelivery(
                    processedOrder._id.toString()
                );
            } catch (notificationError) {
                console.error(
                    "BUYER DELIVERY NOTIFICATION FAILED:",
                    notificationError
                );
            }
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

        if (
            !["seller", "admin", "superadmin"].includes(
                req.user.role
            )
        ) {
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


/* =========================================================
   4. NOTIFY BUYER OF DELIVERY
========================================================= */

export const notifyBuyerDelivery = async (
    orderId: string
) => {
    const order = await Order.findById(orderId)
        .select("+delivery")
        .populate("buyer", "name email")
        .populate("listing", "title");

    if (!order) {
        throw new Error("Order not found");
    }

    if (
        order.paymentStatus !== "success" ||
        !order.delivery
    ) {
        throw new Error("Order is not ready for delivery");
    }

    if (order.deliveryEmailStatus === "sent") {
        return;
    }

    const claimedOrder = await Order.findOneAndUpdate(
        {
            _id: orderId,
            deliveryEmailStatus: {
                $in: ["pending", "failed"],
            },
        },
        {
            $set: {
                deliveryEmailStatus: "sending",
            },
        },
        { new: true }
    )
        .populate("buyer", "name email")
        .populate("listing", "title deliveryMethod");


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
            $set: {
                deliveryEmailStatus: "failed",
            },
        });

        throw error;
    }
};


/* =========================================================
   5. SUBMIT MANUAL DELIVERY
========================================================= */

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

        const orderIdParam = req.params.orderId;
        const orderId = Array.isArray(orderIdParam)
            ? orderIdParam[0]
            : orderIdParam;

        if (!orderId) {
            return res.status(400).json({
                message: "Order ID is required",
            });
        }

        const {
            username,
            password,
            recoveryContact,
            instructions,
        } = req.body;

        if (
            typeof username !== "string" ||
            !username.trim() ||
            typeof password !== "string" ||
            !password.trim()
        ) {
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

        if (
            order.paymentStatus !== "success" ||
            order.status !== "awaiting_delivery" ||
            order.refundStatus !== "none"
        ) {
            return res.status(400).json({
                message: "This order is not eligible for delivery",
            });
        }

        const listing = await Listing.findById(order.listing);

        if (
            !listing ||
            listing.deliveryMethod !== "manual"
        ) {
            return res.status(400).json({
                message: "This order does not use manual delivery",
            });
        }

        const deliverySubmittedAt = new Date();

        const deliveredOrder = await Order.findOneAndUpdate(
            {
                _id: orderId,
                seller: req.user.userId,
                paymentStatus: "success",
                status: "awaiting_delivery",
                refundStatus: "none",
                deliverySubmittedAt: null,
            },
            {
                $set: {
                    delivery: {
                        username: encrypt(username.trim()),
                        password: encrypt(password.trim()),
                        recoveryContact:
                            typeof recoveryContact === "string" &&
                                recoveryContact.trim()
                                ? encrypt(recoveryContact.trim())
                                : null,
                        instructions:
                            typeof instructions === "string" &&
                                instructions.trim()
                                ? encrypt(instructions.trim())
                                : null,
                    },
                    status: "delivered",
                    deliverySubmittedAt,
                },
            },
            { new: true }
        );

        if (!deliveredOrder) {
            return res.status(409).json({
                message: "Delivery has already been submitted or this order is no longer eligible",
            });
        }

        await notifyBuyerDelivery(orderId);

        return res.status(200).json({
            message: "Delivery submitted and buyer notified successfully",
        });

    } catch (error) {
        console.error("MANUAL DELIVERY ERROR:", error);

        return res.status(500).json({
            message:
                "Delivery may have been saved, but buyer notification failed. Please check the order before retrying.",
        });
    }
};


/* =========================================================
   6. NOTIFY SELLER OF NEW ORDER
========================================================= */

export async function notifySellerNewOrder(
    orderId: string
) {
    const order = await Order.findById(orderId)
        .populate("seller", "name email")
        .populate("listing", "title deliveryMethod");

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
            sellerEmailStatus: {
                $in: ["pending", "failed"],
            },
        },
        {
            $set: {
                sellerEmailStatus: "sending",
            },
        },
        { new: true }
    )
        .populate("seller", "name email")
        .populate("listing", "title deliveryMethod");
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
            deliveryMethod: listing.deliveryMethod, deliveryDeadline:
                claimedOrder.deliveryDeadline ?? null,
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



/* =========================================================
   7. REQUEST REFUND FOR UNDELIVERED ORDER
========================================================= */

export const requestDeliveryRefund = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const orderId = req.params.orderId;

        const order = await Order.findOne({
            _id: orderId,
            buyer: req.user.userId,
        });

        if (!order) {
            return res.status(404).json({
                message: "Order not found or you do not own this order",
            });
        }

        if (
            order.paymentStatus !== "success" ||
            order.status !== "awaiting_delivery" ||
            order.refundStatus !== "none" ||
            order.deliverySubmittedAt
        ) {
            return res.status(400).json({
                message:
                    "This order is not eligible for a delivery refund",
            });
        }

        if (!order.deliveryDeadline) {
            return res.status(400).json({
                message: "This order has no delivery deadline",
            });
        }

        const requestedAt = new Date();

        if (requestedAt <= order.deliveryDeadline) {
            return res.status(400).json({
                message:
                    "The seller's delivery deadline has not passed",
            });
        }

        // Atomically claim the refund request.
        const updatedOrder = await Order.findOneAndUpdate(
            {
                _id: order._id,
                buyer: req.user.userId,
                paymentStatus: "success",
                status: "awaiting_delivery",
                refundStatus: "none",
                deliverySubmittedAt: null,
                deliveryDeadline: { $lt: requestedAt },
                payoutStatus: "pending",
                payoutReference: null,
            },
            {
                $set: {
                    refundStatus: "requested",
                    status: "disputed",
                    refundReason:
                        "Seller failed to deliver within 24 hours",
                    refundRequestedAt: requestedAt,
                },
            },
            { new: true }
        );

        if (!updatedOrder) {
            return res.status(409).json({
                message:
                    "The order changed while your refund was being requested. Please refresh and try again.",
            });
        }

        return res.status(200).json({
            message:
                "Refund request submitted successfully. An admin will review it.",
            order: updatedOrder,
        });

    } catch (error) {
        console.error("REFUND REQUEST ERROR:", error);

        return res.status(500).json({
            message: "Failed to submit refund request",
        });
    }
};
/* =========================================================
   8. GET REFUND REQUESTS
========================================================= */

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

        if (!isAdmin(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can view refund requests",
            });
        }

        const orders = await Order.find({
            refundStatus: "requested",
        })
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


/* =========================================================
   9. APPROVE REFUND
========================================================= */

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

        if (!isAdmin(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can approve refunds",
            });
        }

        const secretKey = process.env.PAYSTACK_SECRET_KEY;

        if (!secretKey) {
            throw new Error("PAYSTACK_SECRET_KEY is missing");
        }

        const existingOrder = await Order.findById(
            req.params.orderId
        );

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

        /*
         * Do not refund an order if a seller transfer has been
         * started, paid, or reversed. These situations need
         * financial reconciliation before refunding.
         */
        if (
            ["processing", "paid", "reversed"].includes(
                existingOrder.payoutStatus
            )
        ) {
            return res.status(409).json({
                message:
                    "This order has an active, completed or reversed seller payout. Manual financial review is required before refunding.",
            });
        }

        if (
            existingOrder.status !== "disputed" ||
            !["requested", "processing"].includes(
                existingOrder.refundStatus
            )
        ) {
            return res.status(409).json({
                message: "This refund cannot be processed in its current state",
            });
        }

        let order = existingOrder;

        if (existingOrder.refundStatus === "requested") {
            const refundReference =
                `CMSREF-${crypto.randomUUID()}`;

            const claimedOrder = await Order.findOneAndUpdate(
                {
                    _id: existingOrder._id,
                    refundStatus: "requested",
                    paymentStatus: "success",
                    status: "disputed",
                    refundReference: null,
                    payoutStatus: {
                        $in: ["pending", "failed"],
                    },
                    payoutReference: null,
                },
                {
                    $set: {
                        refundStatus: "processing",
                        refundReference,
                    },
                },
                { new: true }
            );

            if (!claimedOrder) {
                return res.status(409).json({
                    message:
                        "The refund could not be claimed. Check the order's current payout and refund status.",
                });
            }

            order = claimedOrder;

        } else if (
            existingOrder.refundStatus !== "processing" ||
            !existingOrder.refundReference
        ) {
            return res.status(409).json({
                message: "Refund is not in a processable state",
            });
        }

        const refundReference = order.refundReference!;

        /*
         * Check Paystack before submitting.
         * Never submit a second refund simply because a previous
         * request timed out.
         */
        try {
            const lookup = await axios.get(
                "https://api.paystack.co/refund",
                {
                    params: {
                        reference: refundReference,
                    },
                    headers: getPaystackHeaders(),
                    timeout: 20000,
                }
            );

            const refunds = lookup.data?.data;

            if (
                Array.isArray(refunds) &&
                refunds.length > 0
            ) {
                return res.status(200).json({
                    message:
                        "An existing Paystack refund was found. Awaiting confirmation.",
                    refundReference,
                    refund: refunds[0],
                });
            }

        } catch (error: any) {
            console.error(
                "PAYSTACK REFUND LOOKUP ERROR:",
                error.response?.data || error.message
            );

            return res.status(503).json({
                message:
                    "Unable to verify whether this refund already exists. No new refund was submitted.",
                refundReference,
            });
        }

        try {
            const response = await axios.post(
                "https://api.paystack.co/refund",
                {
                    transaction: order.paymentReference,
                    reference: refundReference,
                    customer_note: "Refund for undelivered order",
                    merchant_note:
                        `Castmind Socials order ${order._id}`,
                },
                {
                    headers: getPaystackHeaders(),
                    timeout: 20000,
                }
            );

            if (!response.data?.status) {
                throw new Error(
                    "Paystack did not confirm the refund request"
                );
            }

            return res.status(202).json({
                message:
                    "Refund submitted to Paystack. Awaiting processing.",
                refundReference,
                refund: response.data.data,
            });

        } catch (error: any) {
            console.error(
                "PAYSTACK REFUND SUBMISSION ERROR:",
                error.response?.data || error.message
            );

            // Keep processing status and the same reference.
            return res.status(202).json({
                message:
                    "Refund submission could not be confirmed. The refund remains processing. Verify with Paystack before taking further action.",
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
};


/* =========================================================
   10. RECONCILE REFUND
========================================================= */

export const reconcileRefund = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        if (!isAdmin(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can check refund status",
            });
        }

        const order = await Order.findById(
            req.params.orderId
        );

        if (!order || !order.refundReference) {
            return res.status(404).json({
                message: "Refund record not found",
            });
        }

        const response = await axios.get(
            "https://api.paystack.co/refund",
            {
                params: {
                    reference: order.refundReference,
                },
                headers: getPaystackHeaders(),
                timeout: 20000,
            }
        );

        const refunds = response.data?.data;

        const refund = Array.isArray(refunds)
            ? refunds.find(
                (item: any) =>
                    item.reference === order.refundReference
            )
            : null;

        if (!refund) {
            return res.status(404).json({
                message: "No matching refund found on Paystack",
            });
        }

        // Do not move a completed refund backwards.
        if (order.refundStatus === "refunded") {
            return res.status(200).json({
                message: "This refund is already completed",
                refundStatus: order.refundStatus,
                paystackStatus: refund.status,
            });
        }

        let newRefundStatus:
            | "none"
            | "requested"
            | "processing"
            | "needs_attention"
            | "refunded"
            | "failed" = order.refundStatus as
            | "none"
            | "requested"
            | "processing"
            | "needs_attention"
            | "refunded"
            | "failed";
        const updateFields: Record<string, unknown> = {};

        if (refund.status === "processed") {
            newRefundStatus = "refunded";

            updateFields.refundStatus = "refunded";
            updateFields.status = "refunded";
            updateFields.paymentStatus = "refunded";
            updateFields.refundProcessedAt = new Date();

        } else if (refund.status === "failed") {
            newRefundStatus = "failed";
            updateFields.refundStatus = "failed";

        } else if (refund.status === "needs-attention") {
            newRefundStatus = "needs_attention";
            updateFields.refundStatus = "needs_attention";

        } else {
            newRefundStatus = "processing";
            updateFields.refundStatus = "processing";
        }

        await Order.findOneAndUpdate(
            {
                _id: order._id,
                refundReference: order.refundReference,
                refundStatus: { $ne: "refunded" },
            },
            {
                $set: updateFields,
            }
        );

        return res.status(200).json({
            message: "Refund status synchronized",
            refundStatus: newRefundStatus,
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


/* =========================================================
   11. GET BUYER ORDERS

   All roles can view their own purchases.
========================================================= */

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
            .populate(
                "listing",
                "title category price image deliveryMethod"
            )
            .populate("seller", "name email")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Your orders retrieved successfully",
            orders,
        });

    } catch (error) {
        console.error("GET BUYER ORDERS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve your orders",
        });
    }
};



export const getBuyerDelivery = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const orderId = req.params.orderId;

        if (!orderId || Array.isArray(orderId)) {
            return res.status(400).json({
                message: "Valid order ID is required",
            });
        }

        // Ownership is checked in the database query itself.
        const order = await Order.findOne({
            _id: orderId,
            buyer: req.user.userId,
            paymentStatus: "success",
            status: {
                $in: ["delivered", "completed", "disputed"],
            },
            refundStatus: "none",
        }).select("+delivery");

        if (!order) {
            return res.status(404).json({
                message:
                    "Order not found, not delivered, or you are not authorized to access it",
            });
        }

        if (
            !order.delivery?.username ||
            !order.delivery?.password
        ) {
            return res.status(404).json({
                message: "Delivery credentials are not available",
            });
        }

        return res.status(200).json({
            message: "Delivery credentials retrieved successfully",
            delivery: {
                username: decrypt(order.delivery.username),
                password: decrypt(order.delivery.password),

                recoveryContact: order.delivery.recoveryContact
                    ? decrypt(order.delivery.recoveryContact)
                    : null,

                instructions: order.delivery.instructions
                    ? decrypt(order.delivery.instructions)
                    : null,
            },
        });

    } catch (error) {
        console.error("GET BUYER DELIVERY ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve delivery credentials",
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

        const response = await axios.get(
            "https://api.paystack.co/bank",
            {
                params: {
                    country: "nigeria",
                    currency: "NGN",
                    perPage: 100,
                },
                headers: getPaystackHeaders(),
                timeout: 20000,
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

        if (
            typeof bankCode !== "string" ||
            !bankCode.trim()
        ) {
            return res.status(400).json({
                message: "Bank code is required",
            });
        }

        const response = await axios.get(
            "https://api.paystack.co/bank/resolve",
            {
                params: {
                    account_number: accountNumber,
                    bank_code: bankCode,
                },
                headers: getPaystackHeaders(),
                timeout: 20000,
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
            message:
                "Unable to verify this bank account. Check the details and try again.",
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

        // Buyers cannot register seller payout accounts.
        if (req.user.role === "buyer") {
            return res.status(403).json({
                message: "Buyers cannot register payout accounts",
            });
        }

        const {
            accountNumber,
            bankCode,
            bankName,
        } = req.body;

        if (
            !/^\d{10}$/.test(accountNumber || "") ||
            typeof bankCode !== "string" ||
            !bankCode.trim()
        ) {
            return res.status(400).json({
                message:
                    "Valid account number and bank code are required",
            });
        }

        const seller = await User.findById(req.user.userId);

        if (!seller) {
            return res.status(404).json({
                message: "User account not found",
            });
        }

        if (seller.get("payoutDetails.recipientCode")) {
            return res.status(409).json({
                message: "A payout account is already registered",
            });
        }

        // Verify the bank account.
        const verification = await axios.get(
            "https://api.paystack.co/bank/resolve",
            {
                params: {
                    account_number: accountNumber,
                    bank_code: bankCode,
                },
                headers: getPaystackHeaders(),
                timeout: 20000,
            }
        );

        const accountName =
            verification.data.data.account_name;

        if (!accountName) {
            throw new Error(
                "Paystack could not verify the account name"
            );
        }

        // Create Paystack transfer recipient.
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
                headers: getPaystackHeaders(),
                timeout: 20000,
            }
        );

        const recipientCode =
            recipientResponse.data?.data?.recipient_code;

        if (!recipientCode) {
            throw new Error(
                "Paystack did not return a recipient code"
            );
        }

        // Store only masked bank details and recipient code.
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
                accountNumberLast4:
                    accountNumber.slice(-4),
                isVerified: true,
            },
        });

    } catch (error: any) {
        console.error(
            "CREATE SELLER RECIPIENT ERROR:",
            error.response?.data || error.message
        );

        return res.status(400).json({
            message:
                "Unable to register payout account. Please check the bank details and try again.",
        });
    }
};

export const confirmOrder = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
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
                deliverySubmittedAt: { $type: "date" },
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
                message:
                    "Order cannot be confirmed. It may not be delivered, may already be completed, or may have a dispute.",
            });
        }

        return res.status(200).json({
            message: "Order confirmed successfully",
            order,
        });

    } catch (error) {
        console.error("CONFIRM ORDER ERROR:", error);

        return res.status(500).json({
            message: "Failed to confirm order",
        });
    }
};


/* =========================================================
   16. BUYER REPORTS A PROBLEM
========================================================= */

export const reportOrderProblem = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const { reason } = req.body;

        if (
            typeof reason !== "string" ||
            !reason.trim()
        ) {
            return res.status(400).json({
                message: "Please provide a reason for the dispute",
            });
        }

        const disputedAt = new Date();

        const sixHoursAgo = new Date(
            disputedAt.getTime() - SIX_HOURS
        );

        const order = await Order.findOneAndUpdate(
            {
                _id: req.params.orderId,
                buyer: req.user.userId,
                paymentStatus: "success",
                status: "delivered",
                refundStatus: "none",
                deliverySubmittedAt: {
                    $gte: sixHoursAgo,
                    $lte: disputedAt,
                },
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
                message:
                    "This order cannot be disputed. The review period may have expired, or the order may already be completed or disputed.",
            });
        }

        return res.status(200).json({
            message:
                "Problem reported successfully. Your order is now under review.",
            order,
        });

    } catch (error) {
        console.error("REPORT ORDER PROBLEM ERROR:", error);

        return res.status(500).json({
            message: "Failed to report order problem",
        });
    }
};


/* =========================================================
   17. AUTOMATICALLY COMPLETE ORDERS AFTER SIX HOURS
========================================================= */

export const autoCompleteOrders = async (
    req: Request,
    res: Response
) => {
    try {
        const cronSecret =
            process.env.ORDER_AUTOCOMPLETE_SECRET;

        if (
            !cronSecret ||
            req.headers["x-cron-secret"] !== cronSecret
        ) {
            return res.status(401).json({
                message: "Unauthorized",
            });
        }

        const sixHoursAgo = new Date(
            Date.now() - SIX_HOURS
        );

        const completedAt = new Date();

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
                    completedAt,
                },
            }
        );

        return res.status(200).json({
            message:
                "Automatic order completion check finished",
            completedOrders: result.modifiedCount,
        });

    } catch (error) {
        console.error(
            "AUTOMATIC ORDER COMPLETION ERROR:",
            error
        );

        return res.status(500).json({
            message: "Failed to complete eligible orders",
        });
    }
};


/* =========================================================
   18. ADMIN APPROVES SELLER PAYOUT
========================================================= */

export const approveSellerPayout = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user || !isAdmin(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can approve seller payouts",
            });
        }

        const existingOrder = await Order.findOne({
            _id: req.params.orderId,
            paymentStatus: "success",
            status: "completed",
            payoutStatus: "pending",
            refundStatus: "none",
        });

        if (!existingOrder) {
            return res.status(400).json({
                message: "Order is not eligible for payout",
            });
        }

        if (
            !Number.isSafeInteger(existingOrder.sellerEarnings) ||
            existingOrder.sellerEarnings <= 0
        ) {
            return res.status(400).json({
                message: "Invalid seller earnings",
            });
        }

        const seller = await User.findById(
            existingOrder.seller
        );

        if (!seller) {
            return res.status(404).json({
                message: "Seller not found",
            });
        }

        const payoutDetails = seller.get("payoutDetails");

        if (
            !payoutDetails?.recipientCode ||
            !payoutDetails?.isVerified
        ) {
            return res.status(400).json({
                message:
                    "Seller has no verified payout account",
            });
        }

        const payoutReference =
            `castmind_${crypto.randomUUID()}`;

        // Atomically claim this payout.
        const order = await Order.findOneAndUpdate(
            {
                _id: existingOrder._id,
                paymentStatus: "success",
                status: "completed",
                payoutStatus: "pending",
                refundStatus: "none",
                payoutReference: null,
            },
            {
                $set: {
                    payoutStatus: "processing",
                    payoutReference,
                },
            },
            { new: true }
        );

        if (!order) {
            return res.status(409).json({
                message:
                    "Another admin has already claimed this payout",
            });
        }

        try {
            const response = await axios.post(
                "https://api.paystack.co/transfer",
                {
                    source: "balance",
                    amount: order.sellerEarnings,
                    recipient: payoutDetails.recipientCode,
                    reference: payoutReference,
                    reason:
                        `Castmind Socials order ${order._id}`,
                },
                {
                    headers: getPaystackHeaders(),
                    timeout: 20000,
                }
            );

            if (!response.data?.status) {
                throw new Error(
                    "Paystack did not confirm the transfer request"
                );
            }

            const transferCode =
                response.data.data?.transfer_code || null;

            await Order.findOneAndUpdate(
                {
                    _id: order._id,
                    payoutReference,
                    payoutStatus: "processing",
                },
                {
                    $set: {
                        payoutTransferCode: transferCode,
                    },
                }
            );

            return res.status(202).json({
                message:
                    "Transfer submitted to Paystack. Awaiting confirmation.",
                orderId: order._id,
                payoutReference,
                amount: order.sellerEarnings,
                currency: order.currency,
                transferCode,
            });

        } catch (error: any) {
            console.error(
                "PAYSTACK TRANSFER ERROR:",
                error.response?.data || error.message
            );

            /*
             * Do not reset payoutStatus to pending.
             * Do not create a new reference.
             * The transfer may have reached Paystack.
             */
            return res.status(202).json({
                message:
                    "Transfer result is uncertain. The payout remains processing. Verify it with Paystack before taking further action.",
                orderId: order._id,
                payoutReference,
            });
        }

    } catch (error: any) {
        console.error(
            "APPROVE SELLER PAYOUT ERROR:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            message: "Unable to process seller payout",
        });
    }
};


/* =========================================================
   19. RECONCILE SELLER PAYOUT WITH PAYSTACK
========================================================= */

export const reconcileSellerPayout = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user || !isAdmin(req.user.role)) {
            return res.status(403).json({
                message: "Only admins can reconcile payouts",
            });
        }

        const order = await Order.findOne({
            _id: req.params.orderId,
            payoutStatus: {
                $in: [
                    "processing",
                    "failed",
                    "paid",
                    "reversed",
                ],
            },
        });

        if (!order || !order.payoutReference) {
            return res.status(404).json({
                message: "Payout record not found",
            });
        }

        const response = await axios.get(
            `https://api.paystack.co/transfer/verify/${encodeURIComponent(
                order.payoutReference
            )}`,
            {
                headers: getPaystackHeaders(),
                timeout: 20000,
            }
        );

        if (
            !response.data?.status ||
            !response.data?.data
        ) {
            return res.status(502).json({
                message:
                    "Could not verify payout with Paystack",
            });
        }

        const transfer = response.data.data;

        const seller = await User.findById(order.seller);

        if (!seller) {
            return res.status(404).json({
                message: "Seller not found",
            });
        }

        const payoutDetails = seller.get("payoutDetails");

        if (
            !payoutDetails?.recipientCode ||
            transfer.recipient?.recipient_code !==
            payoutDetails.recipientCode
        ) {
            return res.status(409).json({
                message:
                    "Transfer recipient does not match the seller's registered payout account. Manual review required.",
            });
        }

        if (
            transfer.reference !== order.payoutReference ||
            transfer.amount !== order.sellerEarnings ||
            transfer.currency !== order.currency
        ) {
            return res.status(409).json({
                message:
                    "Paystack transfer details do not match this order. Manual review required.",
            });
        }

        const updateFields: Record<string, unknown> = {};

        if (transfer.status === "success") {
            updateFields.payoutStatus = "paid";
            updateFields.payoutPaidAt = new Date();
            updateFields.payoutFailureReason = null;

            if (transfer.transfer_code) {
                updateFields.payoutTransferCode =
                    transfer.transfer_code;
            }
        } else if (transfer.status === "failed") {
            updateFields.payoutStatus = "failed";
            updateFields.payoutFailureReason =
                transfer.reason ||
                "Paystack reported that the transfer failed";

        } else if (transfer.status === "reversed") {
            updateFields.payoutStatus = "reversed";
            updateFields.payoutFailureReason =
                transfer.reason ||
                "Paystack reversed this transfer";

        } else if (
            ["pending", "otp", "processing"].includes(
                transfer.status
            )
        ) {
            updateFields.payoutStatus = "processing";
        }

        let updatedOrder = order;

        if (Object.keys(updateFields).length > 0) {
            /*
             * Do not allow an old Paystack response to move a
             * reversed payout back to paid, or a paid payout
             * backwards to processing/failed.
             */
            const currentStatus = order.payoutStatus;

            const terminalConflict =
                currentStatus === "reversed" &&
                transfer.status !== "reversed";

            const paidConflict =
                currentStatus === "paid" &&
                transfer.status !== "success" &&
                transfer.status !== "reversed";

            if (terminalConflict || paidConflict) {
                return res.status(409).json({
                    message:
                        "Paystack's response conflicts with the current payout state. Manual review is required.",
                    currentPayoutStatus: currentStatus,
                    paystackStatus: transfer.status,
                });
            }

            updatedOrder = await Order.findOneAndUpdate(
                {
                    _id: order._id,
                    payoutReference: order.payoutReference,
                    payoutStatus: currentStatus,
                },
                {
                    $set: updateFields,
                },
                { new: true }
            ) || order;
        }

        return res.status(200).json({
            message: "Payout verification completed",
            orderId: order._id,
            payoutReference: order.payoutReference,
            payoutStatus: updatedOrder.payoutStatus,
            transferStatus: transfer.status,
            amount: transfer.amount,
            currency: transfer.currency,
        });

    } catch (error: any) {
        console.error(
            "RECONCILE PAYOUT ERROR:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            message: "Failed to reconcile payout",
        });
    }
}
export const getSellerPayoutAccount = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const seller = await User.findById(req.user.userId);

        if (!seller) {
            return res.status(404).json({
                message: "User account not found",
            });
        }

        const payoutDetails = seller.get("payoutDetails");

        if (!payoutDetails?.recipientCode) {
            return res.status(200).json({
                payoutDetails: null,
            });
        }

        return res.status(200).json({
            payoutDetails: {
                bankName: payoutDetails.bankName,
                accountName: payoutDetails.accountName,
                accountNumberLast4:
                    payoutDetails.accountNumberLast4,
                isVerified: payoutDetails.isVerified,
            },
        });

    } catch (error) {
        console.error("GET SELLER PAYOUT ACCOUNT ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve payout account",
        });
    }
};