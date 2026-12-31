
import express from "express";
import upload from "../middleware/upload.js";
import { createListing,getAllListings, getMyListings, updateListing,deleteListing, getSingleListing, searchListings, uploadListingImage } from "../controllers/listingController.js";
import { protect, authorizeRoles } from "../middleware/authMiddleware.js";

const router = express.Router();
router.delete(
    "/:id",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    deleteListing
);
router.put(
    "/:id",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    updateListing
);
router.get(
    "/my-listings",
    protect,
    authorizeRoles("seller", "admin", "superadmin"),
    getMyListings
);
router.get("/", getAllListings);
router.post(
    "/",
    protect,
    authorizeRoles("seller","admin"),
    createListing
);
router.get("/:id", getSingleListing);
router.get("/search", searchListings);
router.post(
    "/upload-image",
    protect,
    authorizeRoles("seller","admin"),
    upload.single("image"),
    uploadListingImage
);

export default router;
