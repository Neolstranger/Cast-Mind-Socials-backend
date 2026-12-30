import { createRateLimiter } from "./rateLimiter.js";

const forgotPasswordLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    message: "Too many password reset requests. Try again after 15 minutes.",
});

export default forgotPasswordLimiter;