import express from "express";
import { protect, authorizeRoles } from "../middleware/authMiddleware.js";

import {
    getAllUsers,
    updateUserStatus,
    deleteUser,
    updateUserRole
} from "../controllers/adminController.js";

const router = express.Router();

router.use(protect, authorizeRoles("admin"));

router.get("/users", getAllUsers);
router.patch("/users/:userId/status", updateUserStatus);
router.delete("/users/:userId", deleteUser);
router.patch("/users/:userId/role", updateUserRole);

export default router;