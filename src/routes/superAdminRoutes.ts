import express from "express";

import {
    protect,
    authorizeRoles
} from "../middleware/authMiddleware.js";

import {
    getSuperAdminStats,
    getAllAdmins,
    updateAdminRole,
    removeAdmin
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

export default router;