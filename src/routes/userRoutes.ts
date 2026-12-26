import express from "express";
import {registerUser,loginUser, } from "../controllers/userControllers.js";
import { protect,authorizeRoles } from "../middleware/authMiddleware.js";
import {createListing,getAllListings,getMyListings} from "../controllers/listingController.js";
import loginLimiter from "../middleware/loginLimiter.js";

const router = express.Router();

router.post("/register", registerUser);
router.post("/login", loginLimiter,loginUser);
router.get(
    "/my-listings",
    protect,
    authorizeRoles("seller"),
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
    authorizeRoles("seller"),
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