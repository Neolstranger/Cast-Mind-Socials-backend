
import type { Request, Response } from "express";
import mongoose from "mongoose";
import Order from "../models/Order.js";
import User from "../models/user.js";
import WithdrawalRequest from "../models/WithdrawalRequest.js";

type AuthRequest = Request & {
    user?: {
        userId: string;
        [key: string]: any;
    };
};


export const getAvailableWithdrawals = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in",
            });
        }

        const sellerId = req.user.userId;

        const orders = await Order.find({
            seller: sellerId,
            paymentStatus: "success",
            status: "completed",
            payoutStatus: "pending",
            refundStatus: "none",
        }).select(
            "_id listing sellerEarnings currency completedAt createdAt"
        );

        const orderIds = orders.map(order => order._id);

        const existingRequests = await WithdrawalRequest.find({
            order: { $in: orderIds },
            status: {
                $in: ["pending", "approved", "processing", "paid"],
            },
        }).select("order");

        const requestedIds = new Set(
            existingRequests.map(request => request.order.toString())
        );

        const availableOrders = orders.filter(
            order => !requestedIds.has(order._id.toString())
        );

        const totalAvailable = availableOrders.reduce(
            (total, order) => total + order.sellerEarnings,
            0
        );

        return res.status(200).json({
            message: "Available earnings retrieved",
            totalAvailable,
            currency: "NGN",
            orders: availableOrders,
        });

    } catch (error) {
        console.error("AVAILABLE WITHDRAWALS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve available earnings",
        });
    }
};



export const requestWithdrawal = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in",
            });
        }

        const sellerId = req.user.userId;
        const { orderId } = req.body;

        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return res.status(400).json({
                message: "Invalid order ID",
            });
        }

        const seller = await User.findById(sellerId);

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
                message: "Please add and verify your bank account first",
            });
        }

        const order = await Order.findOne({
            _id: orderId,
            seller: sellerId,
            paymentStatus: "success",
            status: "completed",
            payoutStatus: "pending",
            payoutReference: null,
            refundStatus: "none",
        });

        if (!order) {
            return res.status(400).json({
                message: "This order is not eligible for withdrawal",
            });
        }

        if (
            !Number.isSafeInteger(order.sellerEarnings) ||
            order.sellerEarnings <= 0
        ) {
            return res.status(400).json({
                message: "Invalid seller earnings",
            });
        }

        const existingRequest = await WithdrawalRequest.findOne({
            order: order._id,
        });

        let withdrawal;

        if (existingRequest) {
            if (existingRequest.status !== "rejected") {
                return res.status(409).json({
                    message: "A withdrawal request already exists for this order",
                });
            }

            // Allow a seller to resubmit a rejected request
            withdrawal = await WithdrawalRequest.findByIdAndUpdate(
                existingRequest._id,
                {
                    $set: {
                        amount: order.sellerEarnings,
                        currency: order.currency,
                        status: "pending",
                        reviewedBy: null,
                        reviewedAt: null,
                        rejectionReason: null,
                        payoutReference: null,
                        paidAt: null,
                    },
                },
                { new: true }
            );
        } else {
            withdrawal = await WithdrawalRequest.create({
                seller: sellerId,
                order: order._id,
                amount: order.sellerEarnings,
                currency: order.currency,
                status: "pending",
            });
        }

        return res.status(201).json({
            message: "Withdrawal request submitted",
            withdrawal,
        });
    } catch (error) {
        console.error("WITHDRAWAL REQUEST ERROR:", error);

        return res.status(500).json({
            message: "Unable to submit withdrawal request",
        });
    }
};

export const getMyWithdrawals = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in",
            });
        }

        const withdrawals = await WithdrawalRequest.find({
            seller: req.user.userId,
        })
            .populate("order", "sellerEarnings listing createdAt")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Withdrawal history retrieved",
            withdrawals,
        });

    } catch (error) {
        console.error("WITHDRAWAL HISTORY ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve withdrawal history",
        });
    }
};
    
