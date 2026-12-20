import express from "express";
import { protect, authorizeRoles } from "../middleware/authMiddleware.js";
import { getSuperAdminStats } from "../controllers/superAdminController.js";

const router = express.Router();

router.use(protect, authorizeRoles("superadmin"));

router.get("/stats", getSuperAdminStats);

export default router;