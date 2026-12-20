import type { Request, Response } from "express";
import mongoose from "mongoose";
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

        if (typeof userId !== "string" || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                message: "Invalid user ID",
            });
        }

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
export const getAllMarketplaceUsers = async (
    req: Request,
    res: Response
) => {
    try {
        const users = await User.find({
            role: { $ne: "superadmin" },
        })
            .select("-password")
            .sort({ createdAt: -1 });

        return res.status(200).json({ users });

    } catch (error) {
        console.error("GET MARKETPLACE USERS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve marketplace users",
        });
    }
};
export const updateMarketplaceUserStatus = async (
    req: Request,
    res: Response
) => {
    try {
        const { userId } = req.params;
        const { isBlocked } = req.body;

        if (typeof userId !== "string" || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                message: "Invalid user ID",
            });
        }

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
                message: "Super Admin accounts cannot be modified.",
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
        console.error("UPDATE MARKETPLACE USER STATUS ERROR:", error);

        return res.status(500).json({
            message: "Unable to update user status",
        });
    }
};
export const updateMarketplaceUserRole = async (
    req: Request,
    res: Response
) => {
    try {
        const { userId } = req.params;
        const { role } = req.body;

        const allowedRoles = ["buyer", "seller", "admin"];

        if (typeof userId !== "string" || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                message: "Invalid user ID",
            });
        }

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({
                message: "Invalid role",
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
                message: "Super Admin accounts cannot be modified.",
            });
        }

        user.role = role;
        await user.save();

        return res.status(200).json({
            message: `User role changed to ${role} successfully`,
        });

    } catch (error) {
        console.error("UPDATE MARKETPLACE USER ROLE ERROR:", error);

        return res.status(500).json({
            message: "Unable to update user role",
        });
    }
};
export const deleteMarketplaceUser = async (
    req: Request,
    res: Response
) => {
    try {
        const { userId } = req.params;

        if (typeof userId !== "string" || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                message: "Invalid user ID",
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
                message: "Super Admin accounts cannot be deleted.",
            });
        }

        await Listing.deleteMany({
            seller: user._id,
        });

        await User.deleteOne({
            _id: user._id,
        });

        return res.status(200).json({
            message: "User and their listings deleted successfully",
        });

    } catch (error) {
        console.error("DELETE MARKETPLACE USER ERROR:", error);

        return res.status(500).json({
            message: "Unable to delete marketplace user",
        });
    }
};
export const getAllMarketplaceListings = async (
    req: Request,
    res: Response
) => {
    try {
        const listings = await Listing.find()
            .populate("seller", "name email")
            .sort({ createdAt: -1 });

        return res.status(200).json({ listings });

    } catch (error) {
        console.error("GET MARKETPLACE LISTINGS ERROR:", error);

        return res.status(500).json({
            message: "Unable to retrieve marketplace listings",
        });
    }
};
export const deleteMarketplaceListing = async (
    req: Request,
    res: Response
) => {
    try {
        const listingId = Array.isArray(req.params.listingId)
            ? req.params.listingId[0]
            : req.params.listingId;

        if (!listingId || !mongoose.Types.ObjectId.isValid(listingId)) {
            return res.status(400).json({
                message: "Invalid listing ID",
            });
        }

        const listing = await Listing.findById(listingId);

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found",
            });
        }

        await Listing.deleteOne({ _id: listingId });

        return res.status(200).json({
            message: "Listing removed successfully",
        });

    } catch (error) {
        console.error("DELETE MARKETPLACE LISTING ERROR:", error);

        return res.status(500).json({
            message: "Unable to delete listing",
        });
    }
};