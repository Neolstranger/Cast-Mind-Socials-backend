import type { Request, Response } from "express";
import bcrypt from "bcrypt";
import User from "../models/user.js";
import jwt from "jsonwebtoken";
import { randomBytes, createHash } from "crypto";
import {
    sendVerificationEmail,
    sendPasswordResetEmail,
} from "../utils/sendEmail.js";
import {
    recordFailedLogin,
    clearFailedLoginAttempts,
} from "../middleware/loginLimiter.js";

const generateToken = () => {
    return randomBytes(32).toString("hex");
};

const hashToken = (token: string) => {
    return createHash("sha256").update(token).digest("hex");
};

const getFrontendUrl = () => {
    const url = process.env.FRONTEND_URL;

    if (!url) {
        throw new Error("FRONTEND_URL is not configured");
    }

    return url.replace(/\/$/, "");
};
export const registerUser = async (req: any, res: any) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({
                message: "Please provide name, email and password",
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: "Password must be at least 8 characters",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingUser = await User.findOne({
            email: normalizedEmail,
        });

        if (existingUser) {
            return res.status(409).json({
                message: "An account with this email already exists",
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const verificationToken = generateToken();

        const user = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password: hashedPassword,
            role: "buyer",
            isEmailVerified: false,
            emailVerificationToken: hashToken(verificationToken),
            emailVerificationExpires: new Date(Date.now() + 15 * 60 * 1000),
        });

        const verificationUrl =
            `${getFrontendUrl()}/verify-email?token=${verificationToken}`;

        try {
            await sendVerificationEmail({
                email: user.email,
                name: user.name,
                verificationUrl,
            });
        } catch (emailError) {
            console.error("Verification email failed:", emailError);

            return res.status(500).json({
                message: "Account created, but verification email could not be sent. Please request another verification email.",
            });
        }

        return res.status(201).json({
            success: true,
            message: "Registration successful. Please check your email to verify your account.",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });

    } catch (error) {
        console.error("Registration error:", error);

        return res.status(500).json({
            message: "Registration failed",
        });
    }
};
export const loginUser = async (req: any, res: any) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: "Please provide email and password",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";

        const user = await User.findOne({
            email: normalizedEmail,
        });

        if (!user) {
            await recordFailedLogin(ip, normalizedEmail);

            return res.status(401).json({
                message: "Invalid email or password",
            });
        }

        if (user.isBlocked) {
            return res.status(403).json({
                message: "Your account has been blocked",
            });
        }

        const isPasswordCorrect = await bcrypt.compare(
            password,
            user.password
        );

        if (!isPasswordCorrect) {
            await recordFailedLogin(ip, normalizedEmail);

            return res.status(401).json({
                message: "Invalid email or password",
            });
        }

        if (!user.isEmailVerified) {
            return res.status(403).json({
                code: "EMAIL_NOT_VERIFIED",
                message: "Please verify your email before logging in.",
            });
        }

        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is not configured");
        }

        await clearFailedLoginAttempts(ip, normalizedEmail);

        user.lastActivityAt = new Date();
        await user.save();

        const token = jwt.sign(
            {
                userId: user._id,
                role: user.role,
            },
            process.env.JWT_SECRET,
            { expiresIn: "1d" }
        );

        return res.status(200).json({
            success: true,
            message: "Login successful",
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });

    } catch (error) {
        console.error("Login error:", error);

        return res.status(500).json({
            message: "Login failed",
        });
    }
};
export const verifyEmail = async (req: any, res: any) => {
    try {
        const { token } = req.body;

        if (!token) {
            return res.status(400).json({
                message: "Verification token is required",
            });
        }

        const hashedToken = hashToken(token);

        const user = await User.findOne({
            emailVerificationToken: hashedToken,
            emailVerificationExpires: { $gt: new Date() },
        });

        if (!user) {
            return res.status(400).json({
                message: "Invalid or expired verification link",
            });
        }

        user.isEmailVerified = true;
        user.emailVerificationToken = null;
        user.emailVerificationExpires = null;

        await user.save();

        return res.status(200).json({
            success: true,
            message: "Email verified successfully. You can now log in.",
        });

    } catch (error) {
        console.error("Email verification error:", error);

        return res.status(500).json({
            message: "Email verification failed",
        });
    }
};
export const resendVerificationEmail = async (req: any, res: any) => {
    try {
        const email = req.body.email?.trim().toLowerCase();

        if (!email) {
            return res.status(400).json({
                message: "Email is required",
            });
        }

        const user = await User.findOne({ email });

        const message =
            "If an unverified account exists with this email, a verification link will be sent.";

        if (!user || user.isEmailVerified) {
            return res.status(200).json({ message });
        }

        const token = generateToken();

        user.emailVerificationToken = hashToken(token);
        user.emailVerificationExpires = new Date(
            Date.now() + 15 * 60 * 1000
        );

        await user.save();

        const verificationUrl =
            `${getFrontendUrl()}/verify-email?token=${token}`;

        await sendVerificationEmail({
            email: user.email,
            name: user.name,
            verificationUrl,
        });

        return res.status(200).json({ message });

    } catch (error) {
        console.error("Resend verification error:", error);

        return res.status(200).json({
            message: "If an unverified account exists with this email, a verification link will be sent.",
        });
    }
};
export const forgotPassword = async (req: any, res: any) => {
    const message =
        "If an account exists with this email, a password reset link will be sent.";

    try {
        const email = req.body.email?.trim().toLowerCase();

        if (!email) {
            return res.status(400).json({
                message: "Email is required",
            });
        }

        const user = await User.findOne({
            email,
            isBlocked: false,
        });

        if (!user) {
            return res.status(200).json({ message });
        }

        const token = generateToken();

        user.passwordResetToken = hashToken(token);
        user.passwordResetExpires = new Date(
            Date.now() + 15 * 60 * 1000
        );

        await user.save();

        const resetUrl =
            `${getFrontendUrl()}/reset-password?token=${token}`;

        await sendPasswordResetEmail({
            email: user.email,
            name: user.name,
            resetUrl,
        });

        return res.status(200).json({ message });

    } catch (error) {
        console.error("Forgot password error:", error);

        return res.status(200).json({ message });
    }
};
export const resetPassword = async (req: any, res: any) => {
    try {
        const { token, newPassword } = req.body;

        if (!token || !newPassword) {
            return res.status(400).json({
                message: "Token and new password are required",
            });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({
                message: "Password must be at least 8 characters",
            });
        }

        const hashedToken = hashToken(token);

        const user = await User.findOne({
            passwordResetToken: hashedToken,
            passwordResetExpires: { $gt: new Date() },
        });

        if (!user) {
            return res.status(400).json({
                message: "Invalid or expired password reset link",
            });
        }

        user.password = await bcrypt.hash(newPassword, 10);

        user.passwordResetToken = null;
        user.passwordResetExpires = null;
        user.passwordChangedAt = new Date();

        await user.save();

        return res.status(200).json({
            success: true,
            message: "Password reset successful. Please log in with your new password.",
        });

    } catch (error) {
        console.error("Password reset error:", error);

        return res.status(500).json({
            message: "Password reset failed",
        });
    }
};