import type { Request, Response } from "express";
import User from "../models/user.js";
import Listing from "../models/Listing.js";

export const getSuperAdminStats = async (
    req: Request,
    res: Response
) => {
    try {
        const totalUsers = await User.countDocuments();

        const totalAdmins = await User.countDocuments({
            role: "admin",
        });

        const totalSellers = await User.countDocuments({
            role: "seller",
        });

        const totalListings = await Listing.countDocuments();

        return res.status(200).json({
            totalUsers,
            totalAdmins,
            totalSellers,
            totalListings,
        });

    } catch (error) {
        console.error("SUPER ADMIN STATS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve marketplace statistics",
        });
    }
};
export const getAllAdmins = async (
    req: Request,
    res: Response
) => {
    try {
        const admins = await User.find({
            role: "admin",
        }).select("-password");

        return res.status(200).json({
            admins,
        });

    } catch (error) {
        console.error("GET ADMINS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve admin accounts",
        });
    }
};export const updateAdminRole = async (
    req: Request,
    res: Response
) => {
    try {
        const { userId } = req.params;
        const { role } = req.body;

        const allowedRoles = ["buyer", "seller"];

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({
                message: "Choose either buyer or seller.",
            });
        }

        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                message: "User not found",
            });
        }

        if (user.role !== "admin") {
            return res.status(400).json({
                message: "This user is not an admin.",
            });
        }

        user.role = role;
        await user.save();

        return res.status(200).json({
            message: `Admin successfully changed to ${role}.`,
        });

    } catch (error) {
        console.error("UPDATE ADMIN ROLE ERROR:", error);

        return res.status(500).json({
            message: "Unable to update admin role",
        });
    }
};
export const removeAdmin = async (
    req: Request,
    res: Response
) => {
    try {
        const { userId } = req.params;

        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                message: "Admin not found",
            });
        }

        if (user.role !== "admin") {
            return res.status(403).json({
                message: "This account is not an ordinary admin account.",
            });
        }

        await Listing.deleteMany({
            seller: user._id,
        });

        await User.deleteOne({
            _id: user._id,
        });

        return res.status(200).json({
            message: "Admin account and their listings removed successfully.",
        });

    } catch (error) {
        console.error("REMOVE ADMIN ERROR:", error);

        return res.status(500).json({
            message: "Unable to remove admin account",
        });
    }
};