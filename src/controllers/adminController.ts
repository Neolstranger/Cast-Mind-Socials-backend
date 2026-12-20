
import type { Request, Response } from "express";
import User from "../models/user.js";
import Listing from "../models/Listing.js";
import mongoose from "mongoose";

// Get all registered users
export const getAllUsers = async (req: Request, res: Response) => {
    try {
        const users = await User.find().select("-password");

        return res.status(200).json({
            users,
        });
    } catch (error) {
        console.error("GET USERS ERROR:", error);
        return res.status(500).json({
            message: "Unable to retrieve users",
        });
    }
};

// Block or unblock a user
export const updateUserStatus = async (req: Request, res: Response) => {
    try {
        const { userId } = req.params;
        const { isBlocked } = req.body;

        if (typeof isBlocked !== "boolean") {
            return res.status(400).json({
                message: "Please provide a valid account status",
            });
        }

        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                message: "User not found",
            });
        }
        if (user.role === "superadmin") {
            return res.status(403).json({
                message: "Super Admin accounts cannot be blocked or unblocked here.",
            });
        }
        user.isBlocked = isBlocked;
        await user.save();

        return res.status(200).json({
            message: isBlocked
                ? "User blocked successfully"
                : "User unblocked successfully",
        });
    } catch (error) {
        console.error("UPDATE USER ERROR:", error);
        return res.status(500).json({
            message: "Unable to update user",
        });
    }
};

export const deleteUser = async (req: Request, res: Response) => {
    const session = await mongoose.startSession();

    try {
        const { userId } = req.params;

        const adminId = (req as any).user?.userId;

        if (userId === adminId) {
            return res.status(400).json({
                message: "You cannot delete your own admin account",
            });
        }

        await session.withTransaction(async () => {
            const user = await User.findById(userId).session(session);

            if (!user) {
                throw new Error("USER_NOT_FOUND");
            }
            if (user.role === "superadmin") {
                throw new Error("SUPERADMIN_PROTECTED");
            }


            if (user.role === "admin") {
                const adminCount = await User.countDocuments({
                    role: "admin",
                }).session(session);

                if (adminCount <= 1) {
                    throw new Error("LAST_ADMIN");
                }
            }


            await Listing.deleteMany({
                seller: user._id,
            }).session(session);


            await User.deleteOne({
                _id: user._id,
            }).session(session);
        });

        return res.status(200).json({
            message: "User and their listings deleted successfully",
        });

    } catch (error) {
        if (error instanceof Error && error.message === "USER_NOT_FOUND") {
            return res.status(404).json({
                message: "User not found",
            });
        }
        if (error instanceof Error && error.message === "SUPERADMIN_PROTECTED") {
            return res.status(403).json({
                message: "Super Admin accounts cannot be deleted.",
            });
        }
        if (error instanceof Error && error.message === "LAST_ADMIN") {
            return res.status(400).json({
                message: "You cannot delete the last admin account",
            });
        }

        console.error("DELETE USER ERROR:", error);

        return res.status(500).json({
            message: "Unable to delete user",
        });

    } finally {
        await session.endSession();
    }
};

// Change a user's role
export const updateUserRole = async (req: Request, res: Response) => {
    try {
        const userId = req.params.userId as string;
        const { role } = req.body;

        const adminId = (req as any).user?.userId;

        // Only allow these roles
        const allowedRoles = ["buyer", "seller", "admin"];

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({
                message: "Invalid role. Choose buyer, seller, or admin.",
            });
        }

        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                message: "Invalid user ID",
            });
        }

        // Prevent an admin from changing their own role
        if (userId === adminId) {
            return res.status(400).json({
                message: "You cannot change your own admin role",
            });
        }

        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                message: "User not found",
            });
        }

        if (user.role === "superadmin") {
            return res.status(403).json({
                message: "Super Admin accounts cannot be modified here.",
            });
        }

        if (role === "superadmin") {
            return res.status(403).json({
                message: "Only the Super Admin can assign this role.",
            });
        }

        if (user.role === "admin" && role !== "admin") {
            const adminCount = await User.countDocuments({
                role: "admin",
            });

            if (adminCount <= 1) {
                return res.status(400).json({
                    message: "You cannot demote the last admin account",
                });
            }
        }

        user.role = role;
        await user.save();

        return res.status(200).json({
            message: `User role changed to ${role} successfully`,
        });

    } catch (error) {
        console.error("UPDATE USER ROLE ERROR:", error);

        return res.status(500).json({
            message: "Unable to update user role",
        });
    }
};
