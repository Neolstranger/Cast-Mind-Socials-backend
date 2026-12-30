import { createRateLimiter } from "./rateLimiter.js";

const registerLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: "Too many registration attempts. Please try again after an hour.",
});

export default registerLimiter;