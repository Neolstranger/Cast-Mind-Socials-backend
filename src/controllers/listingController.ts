import cloudinary from "../config/cloudinary.js";
import { Readable } from "stream";
import type { Request, Response } from "express";
import Listing from "../models/Listing.js";
import type { SortOrder } from "mongoose";

interface AuthRequest extends Request {
    user?: {
        userId: string;
        role: string;
    };
}

export const createListing = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        // Get listing information from the request
        const {
            title,
            description,
            category,
            price,
            image
        } = req.body;

        // Check that all fields are provided
        if (
            !title ||
            !description ||
            !category ||
            price === undefined ||
            !image
        ) {
            return res.status(400).json({
                message: "Please provide all listing details"
            });
        }

        // Check that the user is logged in
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first"
            });
        }

        // Create the listing
        const listing = await Listing.create({
            title,
            description,
            category,
            price,
            image,
            seller: req.user.userId
        });

        return res.status(201).json({
            message: "Listing created successfully",
            listing
        });

    } catch (error) {
        console.error("CREATE LISTING ERROR:", error);

        return res.status(500).json({
            message: "Failed to create listing"
        });
    }
};


export const getAllListings = async (
    req: Request,
    res: Response
) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

        const skip = (page - 1) * limit;

        const filter: any = {
            status: "available"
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
            listings
        });

    } catch (error) {
        console.error("GET LISTINGS ERROR:", error);

        return res.status(500).json({
            message: "Failed to retrieve listings"
        });
    }
};

export const getMyListings = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first"
            });
        }

        const listings = await Listing.find({
            seller: req.user.userId
        }).sort({ createdAt: -1 });

        return res.status(200).json({
            message: "Your listings retrieved successfully",
            total: listings.length,
            listings
        });

    } catch (error) {
        console.error("GET MY LISTINGS ERROR:", error);

        return res.status(500).json({
            message: "Failed to retrieve your listings"
        });
    }
};export const updateListing = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first"
            });
        }

        const listing = await Listing.findOne({
            _id: req.params.id,
            seller: req.user.userId
        });

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found or you do not own it"
            });
        }

        const { title, description, category, price, image } = req.body;

        // Only allow these fields to be updated
        if (title !== undefined) listing.title = title;
        if (description !== undefined) listing.description = description;
        if (category !== undefined) listing.category = category;
        if (price !== undefined) listing.price = price;
        if (image !== undefined) listing.image = image;

        const updatedListing = await listing.save();

        return res.status(200).json({
            message: "Listing updated successfully",
            listing: updatedListing
        });

    } catch (error) {
        console.error("UPDATE LISTING ERROR:", error);

        return res.status(500).json({
            message: "Failed to update listing"
        });
    }
};
export const deleteListing = async (
    req: AuthRequest,
    res: Response
) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                message: "Please log in first"
            });
        }

        const listing = await Listing.findOneAndDelete({
            _id: req.params.id,
            seller: req.user.userId
        });

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found or you do not own it"
            });
        }

        return res.status(200).json({
            message: "Listing deleted successfully"
        });

    } catch (error) {
        console.error("DELETE LISTING ERROR:", error);

        return res.status(500).json({
            message: "Failed to delete listing"
        });
    }
};export const getSingleListing = async (
    req: Request,
    res: Response
) => {
    try {
        const listing = await Listing.findById(req.params.id)
            .populate("seller", "name");

        if (!listing) {
            return res.status(404).json({
                message: "Listing not found"
            });
        }

        return res.status(200).json({
            message: "Listing retrieved successfully",
            listing
        });

    } catch (error) {
        console.error("GET SINGLE LISTING ERROR:", error);

        return res.status(400).json({
            message: "Invalid listing ID"
        });
    }
};export const searchListings = async (
    req: Request,
    res: Response
) => {
    try {
        const search = req.query.search as string;

        if (!search || !search.trim()) {
            return res.status(400).json({
                message: "Please enter a search term"
            });
        }

        const listings = await Listing.find({
            status: "available",
            $or: [
                { title: { $regex: search, $options: "i" } },
                { description: { $regex: search, $options: "i" } }
            ]
        }).populate("seller", "name");

        return res.status(200).json({
            message: "Search completed successfully",
            total: listings.length,
            listings
        });

    } catch (error) {
        console.error("SEARCH LISTINGS ERROR:", error);

        return res.status(500).json({
            message: "Failed to search listings"
        });
    }
};

export const uploadListingImage = async (
    req: Request,
    res: Response
) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                message: "Please select an image"
            });
        }

        const uploadStream = cloudinary.uploader.upload_stream(
            {
                folder: "castmind-listings",
                resource_type: "image"
            },
            (error, result) => {
                if (error || !result) {
                    console.error("CLOUDINARY ERROR:", error);

                    return res.status(500).json({
                        message: "Image upload failed"
                    });
                }

                return res.status(200).json({
                    message: "Image uploaded successfully",
                    imageUrl: result.secure_url
                });
            }
        );

        Readable.from(req.file.buffer).pipe(uploadStream);

    } catch (error) {
        console.error("IMAGE UPLOAD ERROR:", error);

        return res.status(500).json({
            message: "Failed to upload image"
        });
    }
};
