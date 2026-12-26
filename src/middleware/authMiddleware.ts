
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import User from "../models/user.js";

interface AuthRequest extends Request {
    user?: {
        userId: string;
        role: string;
    };
}

const INACTIVITY_LIMIT = 30 * 60 * 1000;

export const protect = async (
    req: AuthRequest,
    res: Response,
    next: NextFunction
) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Not authorized. No token provided.",
            });
        }

        const token = authHeader.split(" ")[1];

        if (!token) {
            return res.status(401).json({
                message: "Invalid token",
            });
        }

        const jwtSecret = process.env.JWT_SECRET;

        if (!jwtSecret) {
            throw new Error("JWT_SECRET is not configured");
        }

        const decoded = jwt.verify(token, jwtSecret);

        if (
            typeof decoded === "string" ||
            typeof decoded.userId !== "string"
        ) {
            return res.status(401).json({
                message: "Invalid token payload",
            });
        }

        const user = await User.findById(decoded.userId);

        if (!user) {
            return res.status(401).json({
                message: "User account not found",
            });
        }

        if (user.isBlocked) {
            return res.status(403).json({
                message: "Your account has been blocked. Contact support.",
            });
        }

        const now = new Date();

        // Handle existing accounts without an activity timestamp
        if (!user.lastActivityAt) {
            user.lastActivityAt = now;
            await user.save();
        } else {
            const inactiveTime =
                now.getTime() - user.lastActivityAt.getTime();

            if (inactiveTime >= INACTIVITY_LIMIT) {
                return res.status(401).json({
                    message: "Session expired due to inactivity. Please log in again.",
                    code: "SESSION_EXPIRED",
                });
            }

            // Update the user's last activity
            user.lastActivityAt = now;
            await user.save();
        }

        req.user = {
            userId: user._id.toString(),
            role: user.role,
        };

        return next();

    } catch (error) {
        console.error("AUTH ERROR:", error);

        return res.status(401).json({
            message: "Invalid or expired token",
        });
    }
};

export const authorizeRoles = (...roles: string[]) => (
    req: AuthRequest,
    res: Response,
    next: NextFunction
) => {
    if (!req.user) {
        return res.status(401).json({
            message: "Please log in first",
        });
    }

    const isSuperAdmin = req.user.role === "superadmin";
    const isAllowed = roles.includes(req.user.role);

    if (!isAllowed && !(isSuperAdmin && roles.includes("admin"))) {
        return res.status(403).json({
            message: "You are not allowed to access this resource",
        });
    }

    next();
};
