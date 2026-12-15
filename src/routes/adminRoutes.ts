
import express from "express";
import { protect, authorizeRoles } from "../middleware/authMiddleware.js";
import {
    getAllUsers,
    updateUserStatus,
    deleteUser
} from "../controllers/adminController.js";

const router = express.Router();

// All routes below require admin access
router.use(protect, authorizeRoles("admin"));

router.get("/users", getAllUsers);

router.patch("/users/:userId/status", updateUserStatus)
router.delete("/users/:userId", deleteUser);;

export default router;
