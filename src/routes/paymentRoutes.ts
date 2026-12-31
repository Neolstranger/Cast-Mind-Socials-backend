import express from "express";
import paymentLimiter from "../middleware/paymentLimiter.js";
import bankResolutionLimiter from "../middleware/bankResolutionLimiter.js";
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
    autoCompleteOrders,
    approveSellerPayout,
    reconcileSellerPayout,
    getBuyerDelivery,
    verifyCustomerPayment,
    getSellerPayoutAccount
} from "../controllers/paymentController.js";
import {
    getAvailableWithdrawals,
    requestWithdrawal,
    getMyWithdrawals,
} from "../controllers/withdrawalController.js";


const router = express.Router();


router.post(
    "/initialize",
    protect,
    paymentLimiter,
    initializePayment
);
router.post(
    "/register-payout-account",
    protect,
    bankResolutionLimiter,
    createSellerRecipient
);

router.post("/verify", protect, verifyCustomerPayment); 
router.post("/webhook", handlePaystackWebhook);
router.get("/seller-orders", protect, getSellerOrders);
router.get("/banks", protect, getPaystackBanks);
router.post(
    "/resolve-bank-account",
    protect,
    bankResolutionLimiter,
    resolveBankAccount
);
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
router.post(
    "/:orderId/approve-payout",
    protect,
    authorizeRoles("admin", "superadmin"),
    approveSellerPayout
);
router.get(
    "/:orderId/reconcile-refund",
    protect,
    authorizeRoles("admin", "superadmin"),
    reconcileRefund
);
router.get("/buyer-orders", protect, getBuyerOrders);
router.post("/auto-complete-orders", autoCompleteOrders);
router.post(
    "/:orderId/reconcile-payout",
    protect,
    authorizeRoles("admin", "superadmin"),
    reconcileSellerPayout
);
router.get(
    "/:orderId/delivery",
    protect,
    getBuyerDelivery
);
router.get(
    "/payout-account",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    getSellerPayoutAccount
);

router.get(
    "/available-withdrawals",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    getAvailableWithdrawals
);

router.post(
    "/request-withdrawal",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    requestWithdrawal
);

router.get(
    "/my-withdrawals",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    getMyWithdrawals
);
export default router;