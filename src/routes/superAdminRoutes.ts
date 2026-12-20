import express from "express";

import {
    protect,
    authorizeRoles
} from "../middleware/authMiddleware.js";

import {
    getSuperAdminStats,
    getAllAdmins,
    updateAdminRole,
    removeAdmin,
    getAllMarketplaceUsers,
    updateMarketplaceUserStatus,
    updateMarketplaceUserRole,
    deleteMarketplaceUser,
    getAllMarketplaceListings,
deleteMarketplaceListing
} from "../controllers/superAdminController.js";

const router = express.Router();

// Superadmin-only protection
router.use(protect, authorizeRoles("superadmin"));

// Dashboard statistics
router.get("/stats", getSuperAdminStats);

// Admin management
router.get("/admins", getAllAdmins);
router.patch("/admins/:userId/role", updateAdminRole);
router.delete("/admins/:userId", removeAdmin);
// User Management
router.get("/users", getAllMarketplaceUsers);
router.patch("/users/:userId/status", updateMarketplaceUserStatus);
router.patch("/users/:userId/role", updateMarketplaceUserRole);
router.delete("/users/:userId", deleteMarketplaceUser);
// Listing Management
router.get("/listings", getAllMarketplaceListings);
router.delete("/listings/:listingId", deleteMarketplaceListing);

export default router;