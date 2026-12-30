import type { RequestHandler } from "express";
import getRedis from "../config/redis.js";

interface RateLimitOptions {
    windowMs: number;
    limit: number;
    message: string;
}

const rateLimitScript = `
    local current = redis.call("INCR", KEYS[1])

    if current == 1 then
        redis.call("PEXPIRE", KEYS[1], ARGV[1])
    end

    local ttl = redis.call("PTTL", KEYS[1])

    return {current, ttl}
`;

export const createRateLimiter = ({
    windowMs,
    limit,
    message,
}: RateLimitOptions): RequestHandler => {
    return async (req, res, next) => {
        try {
            const redis = getRedis();

            const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";

            const key = `rate-limit:${req.baseUrl}${req.path}:${ip}`;

            const result = await redis.eval(
                rateLimitScript,
                1,
                key,
                windowMs
            ) as [number, number];

            const [attempts, ttl] = result;

            if (attempts > limit) {
                res.setHeader(
                    "Retry-After",
                    Math.ceil(ttl / 1000)
                );

                return res.status(429).json({
                    success: false,
                    message,
                });
            }

            next();
        } catch (error) {
            console.error("Rate limiter error:", error);

            return res.status(503).json({
                success: false,
                message: "Security service temporarily unavailable. Please try again.",
            });
        }
    };
};