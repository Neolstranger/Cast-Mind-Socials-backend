import "dotenv/config";
import getRedis from "./config/redis.js";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import connectDB from "./config/db.js";
import userRoutes from "./routes/userRoutes.js";
import listingRoutes from "./routes/listingRoutes.js";
import contactRoutes from "./routes/contactRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import superAdminRoutes from "./routes/superAdminRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";

dotenv.config();

const app = express();

app.use(cors());


app.use(
    "/api/payments/webhook",
    express.raw({
        type: "application/json",
        limit: "1mb",
    })
);

app.use(express.json());
app.set("trust proxy", 1);
app.use(express.urlencoded({ extended: true }));

app.use("/api/users", userRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/superadmin", superAdminRoutes);
app.use("/api/payments", paymentRoutes);

const PORT = process.env.PORT || 5000;

app.get("/", (req, res) => {
    res.send("Castmind Socials backend is running!");
});

const startServer = async () => {
    try {
        await connectDB();
        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });
        const redis = getRedis();

try {
    const result = await redis.ping();
    console.log("PRODUCTION REDIS TEST:", result);
} catch (error) {
    console.error("PRODUCTION REDIS TEST FAILED:", error);
}
    } catch (error) {
        console.error("Failed to start server:", error);
        process.exit(1);
    }
};

startServer();
