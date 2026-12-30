import { createRateLimiter } from "./rateLimiter.js";

const paymentLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    message: "Too many payment initialization attempts. Try again after 15 minutes.",
});

export default paymentLimiter;