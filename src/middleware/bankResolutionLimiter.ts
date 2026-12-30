import { createRateLimiter } from "./rateLimiter.js";

const bankResolutionLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: "Too many bank account verification attempts. Try again after 15 minutes.",
});

export default bankResolutionLimiter;