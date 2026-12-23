import express from "express";

import {
    initializePayment,
    handlePaystackWebhook,
    getSellerOrders,
} from "../controllers/paymentController.js";

import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/initialize", protect, initializePayment);
router.post("/webhook", handlePaystackWebhook);
router.get("/seller-orders", protect, getSellerOrders);
export default router;