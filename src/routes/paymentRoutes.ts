import express from "express";

import {
    initializePayment,
    handlePaystackWebhook,
} from "../controllers/paymentController.js";

import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/initialize", protect, initializePayment);

// Paystack sends notifications without a user login token
router.post("/webhook", handlePaystackWebhook);

export default router;