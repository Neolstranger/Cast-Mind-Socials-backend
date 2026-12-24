import express from "express";
import {
    protect,
    authorizeRoles
} from "../middleware/authMiddleware.js";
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
    getPaystackBanks,
    resolveBankAccount,
    createSellerRecipient,
      confirmOrder,
      reportOrderProblem,
      autoCompleteOrders
} from "../controllers/paymentController.js";


const router = express.Router();
router.post(
    "/register-payout-account",
    protect,
    createSellerRecipient
);
router.post("/initialize", protect, initializePayment);
router.post("/webhook", handlePaystackWebhook);
router.get("/seller-orders", protect, getSellerOrders);
router.get("/banks", protect, getPaystackBanks);
router.post("/resolve-bank-account", protect, resolveBankAccount);
router.post("/:orderId/confirm", protect, confirmOrder);
router.post("/:orderId/report-problem", protect, reportOrderProblem);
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
    authorizeRoles("admin", "superadmin"),
    getRefundRequests
);

router.post(
    "/:orderId/approve-refund",
    protect,
    authorizeRoles("admin", "superadmin"),
    approveRefund
);

router.get(
    "/:orderId/reconcile-refund",
    protect,
    authorizeRoles("admin", "superadmin"),
    reconcileRefund
);
router.get("/buyer-orders", protect, getBuyerOrders);
router.post("/auto-complete-orders", autoCompleteOrders);
export default router;