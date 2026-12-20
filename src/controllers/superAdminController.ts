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