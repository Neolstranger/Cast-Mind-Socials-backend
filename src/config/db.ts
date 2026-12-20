
import mongoose from "mongoose";
import Listing from "../models/Listing.js";

const connectDB = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI as string);

        console.log("MongoDB connected successfully");

        // Explicitly create and verify listing indexes
        await Listing.createIndexes();

        console.log("Listing indexes created successfully");

    } catch (error) {
        console.error("MongoDB connection or index creation failed:", error);
        process.exit(1);
    }
};

export default connectDB;
