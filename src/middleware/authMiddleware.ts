import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

interface AuthRequest extends Request {
    user?: {
        userId: string;
        role: string;
    };
}
export const protect = (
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
            typeof decoded.userId !== "string" ||
            typeof decoded.role !== "string"
        ) {
            throw new Error("Invalid token payload");
        }

        req.user = {
            userId: decoded.userId,
            role: decoded.role,
        };

        return next();

    } catch (error) {
        console.error("JWT ERROR:", error);

        return res.status(401).json({
            message: "Invalid or expired token",
        });
    }
};

export const authorizeRoles = (...roles: string[]) => {
    return (
        req: AuthRequest,
        res: Response,
        next: NextFunction
    ) => {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        if (!roles.includes(req.user.role)) {
            return res.status(403).json({
                message: "You are not allowed to access this resource",
            });
        }

        next();
    };
};
