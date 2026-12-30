import { createRateLimiter } from "./rateLimiter.js";

const resetPasswordLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    message: "Too many password reset attempts. Try again after 15 minutes.",
});

export default resetPasswordLimiter;