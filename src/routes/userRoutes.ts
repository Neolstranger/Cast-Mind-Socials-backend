import express from "express";
import {registerUser,loginUser,verifyEmail,resendVerificationEmail,forgotPassword,resetPassword, } from "../controllers/userControllers.js";
import { protect,authorizeRoles } from "../middleware/authMiddleware.js";
import {getMyListings} from "../controllers/listingController.js";
import loginLimiter from "../middleware/loginLimiter.js";
import registerLimiter from "../middleware/registerLimiter.js";
import forgotPasswordLimiter from "../middleware/forgotPasswordLimiter.js";
import resetPasswordLimiter from "../middleware/resetPasswordLimiter.js";
import verificationLimiter from "../middleware/verificationLimiter.js";

const router = express.Router();

router.post("/register", registerLimiter, registerUser);

router.post("/login", loginLimiter, loginUser);

router.post("/verify-email", verificationLimiter, verifyEmail);

router.post("/resend-verification", verificationLimiter, resendVerificationEmail);

router.post("/forgot-password", forgotPasswordLimiter, forgotPassword);

router.post("/reset-password", resetPasswordLimiter, resetPassword);
router.get(
    "/my-listings",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    getMyListings
);
router.get("/profile", protect, (req, res) => {
    res.status(200).json({
        message: "You are authorized!"
    });
});

router.get(
    "/seller-dashboard",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    (req, res) => {
        res.json({
            message: "Welcome to the seller dashboard"
        });
    }
);

// Only admins can access
router.get(
    "/admin-dashboard",
    protect,
    authorizeRoles("admin"),
    (req, res) => {
        res.json({
            message: "Welcome to the admin dashboard"
        });
    }
);

// Buyers and sellers can access
router.get(
    "/marketplace",
    protect,
    authorizeRoles("buyer", "seller"),
    (req, res) => {
        res.json({
            message: "Welcome to the marketplace"
        });
    }
);

export default router;