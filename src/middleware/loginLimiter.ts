import type { RequestHandler } from "express";
import { createHash } from "crypto";
import getRedis from "../config/redis.js";

const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 15 * 60;

const getLoginKey = (ip: string, email: string) => {
    const identifier = createHash("sha256")
        .update(`${ip}:${email}`)
        .digest("hex");

    return `login-attempts:${identifier}`;
};

export const recordFailedLogin = async (
    ip: string,
    email: string
) => {
    const redis = getRedis();
    const key = getLoginKey(ip, email);
    console.log("LOGIN REDIS STATUS:", redis.status);

const attemptsResult = await redis.get(key);

console.log("LOGIN REDIS GET RESULT:", attemptsResult);


    const attempts = await redis.incr(key);

    if (attempts === 1) {
        await redis.expire(key, WINDOW_SECONDS);
    }
};

export const clearFailedLoginAttempts = async (
    ip: string,
    email: string
) => {
    const redis = getRedis();
    const key = getLoginKey(ip, email);

    await redis.del(key);
};

const loginLimiter: RequestHandler = async (req, res, next) => {
    try {
        const email =
            typeof req.body?.email === "string"
                ? req.body.email.trim().toLowerCase()
                : "";

        if (!email) {
            return next();
        }

        const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";

        const redis = getRedis();
        const key = getLoginKey(ip, email);

        const attempts = Number(await redis.get(key) ?? 0);

        if (attempts >= MAX_ATTEMPTS) {
            const ttl = await redis.ttl(key);

            res.setHeader("Retry-After", Math.max(ttl, 1));

            return res.status(429).json({
                success: false,
                message: "Too many failed login attempts. Please try again after 15 minutes.",
            });
        }

        next();
    } catch (error) {
    console.error("LOGIN LIMITER ERROR:", error);

    if (error instanceof Error) {
        console.error("ERROR MESSAGE:", error.message);
        console.error("ERROR STACK:", error.stack);
    }

    return res.status(503).json({
        success: false,
        message: "Security service temporarily unavailable. Please try again.",
    });
}
};

export default loginLimiter;