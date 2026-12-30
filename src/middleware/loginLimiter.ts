import { createRateLimiter } from "./rateLimiter.js";

const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    message: "Too many login attempts. Please try again after 15 minutes.",
});

export default loginLimiter;