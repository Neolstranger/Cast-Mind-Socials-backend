
import { Redis } from "ioredis";

let redis: Redis | null = null;

const getRedis = (): Redis => {
    if (redis) return redis;

    const redisUrl = process.env.REDIS_URL;

    if (!redisUrl) {
        throw new Error("REDIS_URL is missing");
    }

    redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 2,
        connectTimeout: 20000,

        // Allow commands to wait while Redis connects.
        enableOfflineQueue: true,

        retryStrategy(times) {
            return Math.min(times * 1000, 10000);
        },
    });

    redis.on("connect", () => {
        console.log("Redis connecting...");
    });

    redis.on("ready", () => {
        console.log("Redis is ready!");
    });

    redis.on("error", (error: Error) => {
        console.error("Redis error:", error.message);
    });

    redis.on("close", () => {
        console.log("Redis connection closed");
    });

    redis.on("reconnecting", () => {
        console.log("Redis reconnecting...");
    });

    return redis;
};

export default getRedis;
