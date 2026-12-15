import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import connectDB from "./config/db.js";
import userRoutes from "./routes/userRoutes.js";
import listingRoutes from "./routes/listingRoutes.js";

dotenv.config();

const app = express();




app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/api/users", userRoutes);
app.use("/api/listings", listingRoutes);


const PORT = process.env.PORT || 5000;

app.get("/", (req, res) => {
    res.send("Castmind Socials backend is running!");
});
app.use("/api/users", userRoutes);
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
const startServer = async () => {
    await connectDB();

    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
};

startServer();