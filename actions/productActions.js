"use server";

import { revalidatePath } from "next/cache";
import mongodb from "@/lib/mongodb";
import Product from "@/models/Product";

function serializeProducts(rawProducts = []) {
    return JSON.parse(JSON.stringify(rawProducts)).map((product) => ({
        ...product,
        _id: product._id?.toString(),
        variants:
            product.variants?.map((v) => ({
                ...v,
                _id: v._id?.toString(),
            })) || [],
    }));
}

export async function getRandomArchiveProducts(limit = 10) {
    try {
        await mongodb();

        // Efficiently pull 'limit' random products from the entire database collection
        const rawProducts = await Product.aggregate([
            { $sample: { size: limit } },
        ]);

        if (!rawProducts || rawProducts.length === 0) {
            return { success: false, products: [] };
        }

        const products = serializeProducts(rawProducts);

        return { success: true, products };
    } catch (error) {
        console.error("Failed to fetch random archive products:", error);
        return { success: false, products: [] };
    }
}

const MAX_PINNED_PRODUCTS = 5;

export async function getPinnedProducts(limit = MAX_PINNED_PRODUCTS) {
    try {
        await mongodb();

        const rawProducts = await Product.find({
            isPinned: true,
            isArchived: { $ne: true },
        })
            .sort({ pinnedAt: -1, createdAt: -1 })
            .limit(Math.min(limit, MAX_PINNED_PRODUCTS))
            .lean();

        const products = serializeProducts(rawProducts);

        return { success: true, products };
    } catch (error) {
        console.error("Failed to fetch pinned products:", error);
        return { success: false, products: [] };
    }
}

export async function togglePinProduct(productId, currentStatus) {
    try {
        if (!productId) {
            return { success: false, message: "Product ID is required." };
        }

        await mongodb();

        const nextPinned = !Boolean(currentStatus);

        // Enforce max 5 pinned products when pinning a new item
        if (nextPinned) {
            const pinnedCount = await Product.countDocuments({
                isPinned: true,
                _id: { $ne: productId },
            });

            if (pinnedCount >= MAX_PINNED_PRODUCTS) {
                return {
                    success: false,
                    limitReached: true,
                    message: `You can only pin up to ${MAX_PINNED_PRODUCTS} products. Unpin one first.`,
                };
            }
        }

        const updated = await Product.findByIdAndUpdate(
            productId,
            {
                isPinned: nextPinned,
                pinnedAt: nextPinned ? new Date() : null,
            },
            { new: true }
        ).lean();

        if (!updated) {
            return { success: false, message: "Product not found." };
        }

        revalidatePath("/products");
        revalidatePath("/admin/products");
        revalidatePath("/dashboard/products");

        return {
            success: true,
            isPinned: Boolean(updated.isPinned),
            pinnedAt: updated.pinnedAt ? new Date(updated.pinnedAt).toISOString() : null,
            message: updated.isPinned
                ? "Product pinned to top!"
                : "Product unpinned.",
        };
    } catch (error) {
        console.error("Failed to toggle product pin status:", error);
        return { success: false, message: "Failed to update pin status." };
    }
}