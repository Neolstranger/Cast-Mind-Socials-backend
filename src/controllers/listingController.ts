
import cloudinary from "../config/cloudinary.js";
import { Readable } from "stream";
import type { Request, Response } from "express";
import Listing from "../models/Listing.js";
import type { SortOrder } from "mongoose";
import crypto from "crypto";
import { encrypt } from "../utils/encryption.js";

interface AuthRequest extends Request {
    user?: {
        userId: string;
        role: string;
    };
}

// CREATE LISTING
export const createListing = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        const {
            title,
            description,
            category,
            price,
            image,
            imageHash,
            deliveryMethod = "manual",
            deliveryCredentials,
        } = req.body;

        // Validate required listing details
        if (
            !title?.trim() ||
            !description?.trim() ||
            !category ||
            price === undefined ||
            !image ||
            !imageHash
        ) {
            return res.status(400).json({
                message: "Please provide all listing details",
            });
        }

        // Check authentication
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        // Validate price
        if (Number(price) <= 0 || !Number.isFinite(Number(price))) {
            return res.status(400).json({
                message: "Please provide a valid price",
            });
        }

        // Validate delivery method
        if (!["automatic", "manual"].includes(deliveryMethod)) {
            return res.status(400).json({
                message: "Invalid delivery method",
            });
        }

        // Automatic delivery requires username and password
        if (
            deliveryMethod === "automatic" &&
            (
                !deliveryCredentials?.username?.trim() ||
                !deliveryCredentials?.password?.trim()
            )
        ) {
            return res.status(400).json({
                message: "Username and password are required for automatic delivery",
            });
        }

        // Check for duplicate image
        const existingImage = await Listing.findOne({ imageHash });

        if (existingImage) {
            return res.status(409).json({
                message: "This image has already been used.",
            });
        }

        // Check for duplicate listing
        const existingListing = await Listing.findOne({
            seller: req.user.userId,
            category,
            title: title.trim(),
        });

        if (existingListing) {
            return res.status(409).json({
                message: "You already have a listing with this title in this category.",
            });
        }

        // Encrypt automatic delivery credentials
        const encryptedCredentials =
            deliveryMethod === "automatic"
                ? {
                    username: encrypt(deliveryCredentials.username.trim()),
                    password: encrypt(deliveryCredentials.password.trim()),
                    recoveryContact: deliveryCredentials.recoveryContact?.trim()
                        ? encrypt(deliveryCredentials.recoveryContact.trim())
                        : null,
                    instructions: deliveryCredentials.instructions?.trim()
                        ? encrypt(deliveryCredentials.instructions.trim())
                        : null,
                }
                : null;

        // Create listing
        const listing = await Listing.create({
            title: title.trim(),
            description: description.trim(),
            category,
            price: Number(price),
            image,
            imageHash,
            seller: req.user.userId,
            deliveryMethod,
            deliveryCredentials: encryptedCredentials,
        });

        return res.status(201).json({
            message: "Listing created successfully",
            listing,
        });

    } catch (error: any) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: "This listing or image already exists.",
            });
        }

        console.error("CREATE LISTING ERROR:", error);

        return res.status(500).json({
            message: "Failed to create listing",
        });
    }
};


// GET ALL LISTINGS
export const getAllListings = async (
    req: Request,
    res: Response
) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

        const skip = (page - 1) * limit;

        const filter: any = {
            status: "available",
        };

        if (req.query.category) {
            filter.category = req.query.category;
        }

        // Sorting options
        const sortOrder: Record<string, SortOrder> =
            req.query.sort === "price-low"
                ? { price: 1 }
                : req.query.sort === "price-high"
                    ? { price: -1 }
                    : { createdAt: -1 };

        const listings = await Listing.find(filter)
            .populate("seller", "name")
            .sort(sortOrder)
            .skip(skip)
            .limit(limit);

        const total = await Listing.countDocuments(filter);

        return res.status(200).json({
            message: "Listings retrieved successfully",
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
            listings,
        });

    } catch (error) {
        console.error("GET LISTINGS ERROR:", error);

        return res.status(500).json({
            message: "Failed to retrieve listings",
        });
    }
};


// GET MY LISTINGS
export const getMyListings = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const listings = await Listing.find({
            seller: req.user.userId,
        }).sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Your listings retrieved successfully",
            total: listings.length,
            listings,
        });

    } catch (error) {
        console.error("GET MY LISTINGS ERROR:", error);

        return res.status(500).json({
            message: "Failed to retrieve your listings",
        });
    }
};


// UPDATE LISTING
export const updateListing = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const listing = await Listing.findOne({
            _id: req.params.id,
            seller: req.user.userId,
        });

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found or you do not own it",
            });
        }

        const {
            title,
            description,
            category,
            price,
            image,
            imageHash,
        } = req.body;

        if (title !== undefined) listing.title = title;
        if (description !== undefined) listing.description = description;
        if (category !== undefined) listing.category = category;

        if (price !== undefined) {
            if (!Number.isFinite(Number(price)) || Number(price) <= 0) {
                return res.status(400).json({
                    message: "Please provide a valid price",
                });
            }

            listing.price = Number(price);
        }

        if (image !== undefined) listing.image = image;
        if (imageHash !== undefined) listing.imageHash = imageHash;

        const updatedListing = await listing.save();

        return res.status(200).json({
            message: "Listing updated successfully",
            listing: updatedListing,
        });

    } catch (error) {
        console.error("UPDATE LISTING ERROR:", error);

        return res.status(500).json({
            message: "Failed to update listing",
        });
    }
};


// DELETE LISTING
export const deleteListing = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first",
            });
        }

        const listing = await Listing.findOneAndDelete({
            _id: req.params.id,
            seller: req.user.userId,
        });

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found or you do not own it",
            });
        }

        return res.status(200).json({
            message: "Listing deleted successfully",
        });

    } catch (error) {
        console.error("DELETE LISTING ERROR:", error);

        return res.status(500).json({
            message: "Failed to delete listing",
        });
    }
};


// GET SINGLE LISTING
export const getSingleListing = async (
    req: Request,
    res: Response
) => {
    try {
        const listing = await Listing.findById(req.params.id)
            .populate("seller", "name");

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found",
            });
        }

        return res.status(200).json({
            message: "Listing retrieved successfully",
            listing,
        });

    } catch (error) {
        console.error("GET SINGLE LISTING ERROR:", error);

        return res.status(400).json({
            message: "Invalid listing ID",
        });
    }
};


// SEARCH LISTINGS
export const searchListings = async (
    req: Request,
    res: Response
) => {
    try {
        const search = req.query.search as string;

        if (!search || !search.trim()) {
            return res.status(400).json({
                message: "Please enter a search term",
            });
        }

        const listings = await Listing.find({
            status: "available",
            $or: [
                { title: { $regex: search, $options: "i" } },
                { description: { $regex: search, $options: "i" } },
            ],
        }).populate("seller", "name");

        return res.status(200).json({
            message: "Search completed successfully",
            total: listings.length,
            listings,
        });

    } catch (error) {
        console.error("SEARCH LISTINGS ERROR:", error);

        return res.status(500).json({
            message: "Failed to search listings",
        });
    }
};


// UPLOAD LISTING IMAGE
export const uploadListingImage = async (
    req: Request,
    res: Response
) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                message: "Please select an image",
            });
        }

        const imageHash = crypto
            .createHash("sha256")
            .update(req.file.buffer)
            .digest("hex");

        const existingListing = await Listing.findOne({ imageHash });

        if (existingListing) {
            return res.status(409).json({
                message: "This image has already been used for another listing.",
            });
        }

        const uploadStream = cloudinary.uploader.upload_stream(
            {
                folder: "castmind-listings",
                resource_type: "image",
            },
            (error, result) => {
                if (error || !result) {
                    console.error("CLOUDINARY ERROR:", error);

                    return res.status(500).json({
                        message: "Image upload failed",
                    });
                }

                return res.status(200).json({
                    message: "Image uploaded successfully",
                    imageUrl: result.secure_url,
                    imageHash,
                });
            }
        );

        Readable.from(req.file.buffer).pipe(uploadStream);

    } catch (error) {
        console.error("IMAGE UPLOAD ERROR:", error);

        return res.status(500).json({
            message: "Failed to upload image",
        });
    }
};
