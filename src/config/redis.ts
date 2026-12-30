import { Redis } from "ioredis";

let redis: Redis | null = null;

const getRedis = (): Redis => {
    if (redis) {
        return redis;
    }

    const redisUrl = process.env.REDIS_URL;

    if (!redisUrl) {
        throw new Error("REDIS_URL is missing from environment variables");
    }

    redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
    });

    redis.on("error", (error) => {
        console.error("Redis connection error:", error.message);
    });

    return redis;
};

export default getRedis;