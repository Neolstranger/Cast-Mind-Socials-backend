import express from "express";

import {
    initializePayment,
    handlePaystackWebhook,
    getSellerOrders,
     submitManualDelivery,
     requestDeliveryRefund,
     getRefundRequests,
       approveRefund,
       reconcileRefund,
       getBuyerOrders,
} from "../controllers/paymentController.js";

import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/initialize", protect, initializePayment);
router.post("/webhook", handlePaystackWebhook);
router.get("/seller-orders", protect, getSellerOrders);
router.post(
    "/:orderId/manual-delivery",
    protect,
    submitManualDelivery
);
router.post(
    "/:orderId/request-refund",
    protect,
    requestDeliveryRefund
);
router.get(
    "/refund-requests",
    protect,
    getRefundRequests
);
  router.post(
    "/:orderId/approve-refund",
    protect,
    approveRefund
);
router.get(
    "/:orderId/reconcile-refund",
    protect,
    reconcileRefund
);
router.get("/buyer-orders", protect, getBuyerOrders);
export default router;