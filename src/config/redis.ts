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
        enableOfflineQueue: false,
        retryStrategy(times) {
            return times <= 3 ? 2000 : null;
        },
    });

    redis.on("ready", () => {
        console.log("Redis is ready!");
    });

    redis.on("error", (error: Error) => {
        console.error("Redis error:", error.message);
    });

    return redis;
};

export default getRedis;