import type { RequestHandler } from "express";

interface LoginAttempt {
    count: number;
    resetAt: number;
}

const attempts = new Map<string, LoginAttempt>();
const windowMs = 15 * 60 * 1000;
const limit = 5;

const loginLimiter: RequestHandler = (req, res, next) => {
    const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const now = Date.now();
    let attempt = attempts.get(key);

    if (!attempt || attempt.resetAt <= now) {
        attempt = { count: 0, resetAt: now + windowMs };
        attempts.set(key, attempt);
    }

    if (attempt.count >= limit) {
        res.setHeader("Retry-After", Math.ceil((attempt.resetAt - now) / 1000));
        res.status(429).json({
            success: false,
            message: "Too many login attempts. Please try again after 15 minutes.",
        });
        return;
    }

    attempt.count += 1;

    const originalEnd = res.end.bind(res);
    res.end = ((...args: Parameters<typeof res.end>) => {
        if (res.statusCode < 400) {
            attempt!.count = Math.max(0, attempt!.count - 1);
        }
        return originalEnd(...args);
    }) as typeof res.end;

    next();
};

export default loginLimiter;