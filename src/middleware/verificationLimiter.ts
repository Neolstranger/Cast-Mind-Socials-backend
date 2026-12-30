import { createRateLimiter } from "./rateLimiter.js";

const verificationLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    message: "Too many verification requests. Try again after 15 minutes.",
});

export default verificationLimiter;