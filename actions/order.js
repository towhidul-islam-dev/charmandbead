"use server";

import dbConnect from "@/lib/mongodb";
import Order from "@/models/Order";
import Product from "@/models/Product";
import User from "@/models/User";
import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import InventoryLog from "@/models/InventoryLog";
import { sendOrderEmail } from "@/lib/email";

function escapeRegex(text) {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
}

export async function createOrder(orderData) {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    await dbConnect();
    const {
      items,
      phone,
      totalAmount,
      userId,
      shippingAddress = {},
      paidAmount,
      dueAmount,
      paymentMethod,
      deliveryCharge,
      mobileBankingFee: frontendFee,
      tran_id,
      paymentDetails,
      email: rawEmail,
    } = orderData;

    if (!userId) throw new Error("User ID is required.");
    if (!items || !Array.isArray(items) || items.length === 0) {
      throw new Error("Cannot create an order with empty items.");
    }

    // --- FINANCIAL CALCULATIONS ---
    let finalMobileBankingFee = frontendFee || 0;
    if (!finalMobileBankingFee && paymentMethod !== "COD") {
      finalMobileBankingFee = Number((totalAmount * 0.015).toFixed(2));
    }

    const normalizedTotal = Number(Number(totalAmount).toFixed(2));

    // 1. Idempotency Check (Prevents duplicate accidental submissions within 30 seconds)
    const existingOrder = await Order.findOne({
      user: userId,
      totalAmount: normalizedTotal,
      createdAt: { $gte: new Date(Date.now() - 30 * 1000) },
    }).session(session);

    if (existingOrder) {
      await session.abortTransaction();
      return { success: true, orderId: existingOrder._id.toString() };
    }

    // 2. Extract Payment Identifiers safely
    const extractedTxnId =
      paymentDetails?.transactionId || tran_id || orderData.transactionId || "";
    const extractedSenderPhone =
      paymentDetails?.sourcePhone || orderData.senderPhone || "";

    // Resolve user details for fallback email/name resolution
    const user = await User.findById(userId)
      .select("email name")
      .session(session);

    // Comprehensive email resolution
    const resolvedEmail = (
      rawEmail ||
      orderData?.email ||
      shippingAddress?.email ||
      user?.email ||
      ""
    ).trim();

    const customerName = (
      shippingAddress?.fullName ||
      shippingAddress?.name ||
      user?.name ||
      "Valued Customer"
    ).trim();

    // 3. Create the Order Document (Matching your MongoDB order.items schema)
    const [newOrder] = await Order.create(
      [
        {
          user: userId,
          items: items.map((i) => {
            const vId =
              i.variant?.variantId || i.variantId || i.variant?._id || null;
            const vName =
              i.variant?.name ||
              i.variantName ||
              i.color ||
              (typeof i.variant === "string" ? i.variant : "Default");

            return {
              product: i.productId || i.product || i._id,
              productName: i.productName || i.name || "Unnamed Product",
              variant: {
                name: vName,
                size: i.size || i.variant?.size || "N/A",
                variantId: vId ? vId.toString() : null,
                image: i.variant?.image || i.imageUrl || i.image || null,
              },
              quantity: Math.max(1, Number(i.quantity) || 1),
              price: Number(i.price) || 0,
              sku: i.sku || i.variant?.sku || "N/A",
              note: i.note || "",
            };
          }),
          shippingAddress: {
            ...shippingAddress,
            email: shippingAddress?.email || resolvedEmail,
          },
          totalAmount: normalizedTotal,
          paidAmount,
          dueAmount,
          paymentMethod,
          deliveryCharge: Number(deliveryCharge || 0),
          mobileBankingFee: Number(finalMobileBankingFee),
          tran_id: extractedTxnId,
          paymentDetails: {
            sourcePhone: extractedSenderPhone,
            transactionId: extractedTxnId,
            deliveryPhone: phone,
            gatewayStatus:
              paymentDetails?.gatewayStatus || "MANUAL_VERIFICATION",
            screenshot:
              paymentDetails?.screenshot || orderData.screenshot || null,
          },
          status: "Pending",
          isStockReduced: false,
        },
      ],
      { session },
    );

    // 4. Group Deductions per Product & Variant to prevent duplicate reductions on multi-item orders
    const productDeductions = items.reduce((acc, item) => {
      const rawProductId = item.productId || item.product || item._id;
      if (!rawProductId) return acc;

      const pId = rawProductId.toString();
      const name = item.productName || item.name || "Product";
      if (!acc[pId]) acc[pId] = { totalQty: 0, variants: {}, name: name };

      const qty = Math.max(1, Number(item.quantity) || 1);
      acc[pId].totalQty += qty;

      const vId =
        item.variant?.variantId || item.variantId || item.variant?._id;
      const vName =
        typeof item.variant === "string"
          ? item.variant
          : item.variant?.name || item.variantName || item.color;
      const key = vId ? vId.toString() : item.sku || vName || "default";

      if (!acc[pId].variants[key]) {
        acc[pId].variants[key] = {
          vId: vId ? vId.toString() : null,
          vName: vName || null,
          qty: 0,
          sku: item.sku || item.variant?.sku,
          size: item.size || item.variant?.size,
        };
      }
      acc[pId].variants[key].qty += qty;

      return acc;
    }, {});

    const orderRef = `#${newOrder._id.toString().slice(-6).toUpperCase()}`;

    // 5. Process Stock Deductions & Validations
    for (const [productId, data] of Object.entries(productDeductions)) {
      const product = await Product.findById(productId).session(session);
      if (!product) throw new Error(`Product "${data.name}" not found.`);

      // Server-Side Minimum Order Quantity (MOQ) Validation
      const minQty = Number(product.minOrderQuantity) || 1;
      if (data.totalQty < minQty) {
        throw new Error(
          `Order quantity for ${data.name} (${data.totalQty}) is below Minimum Order Quantity (${minQty}).`,
        );
      }

      if (
        product.hasVariants &&
        Array.isArray(product.variants) &&
        product.variants.length > 0
      ) {
        for (const orderedVar of Object.values(data.variants)) {
          const searchId = orderedVar.vId ? orderedVar.vId.trim() : null;
          const searchSku = orderedVar.sku ? orderedVar.sku.trim() : null;
          const searchName = orderedVar.vName
            ? orderedVar.vName.toLowerCase().trim()
            : null;
          const searchSize = orderedVar.size
            ? orderedVar.size.toLowerCase().trim()
            : null;

          let target = null;

          // 1. Strict Match by Variant ID against product.variants._id
          if (searchId) {
            target = product.variants.find(
              (v) => v._id && v._id.toString() === searchId,
            );
            if (!target && typeof product.variants.id === "function") {
              try {
                target = product.variants.id(searchId);
              } catch (e) {}
            }
          }

          // 2. Match by SKU
          if (!target && searchSku) {
            target = product.variants.find(
              (v) => v.sku && v.sku.trim() === searchSku,
            );
          }

          // 3. Strict fallback match by exact color/name and size combination
          if (!target && searchName) {
            target = product.variants.find((v) => {
              const vColor = (v.color || v.name || "").toLowerCase().trim();
              const vSize = (v.size || "").toLowerCase().trim();

              const nameMatch = vColor === searchName;
              const sizeMatch =
                !searchSize || searchSize === "n/a"
                  ? !vSize
                  : vSize === searchSize;

              return nameMatch && sizeMatch;
            });
          }

          if (!target) {
            throw new Error(
              `Selected variant not found for product "${data.name}". Please re-add the item to your cart.`,
            );
          }

          const currentVariantStock = Number(target.stock) || 0;
          if (currentVariantStock < orderedVar.qty) {
            const variantDisplayName =
              `${target.color || ""} ${target.size || ""}`.trim() ||
              target.name ||
              "Variant";
            throw new Error(
              `Oops! Someone just bought the last ${data.name} (${variantDisplayName}). Please lower the quantity or remove the item from your cart.`,
            );
          }

          // Atomic deduction targeting the exact matched variant _id
          const stockUpdate = await Product.updateOne(
            {
              _id: productId,
              variants: {
                $elemMatch: {
                  _id: target._id,
                  stock: { $gte: orderedVar.qty },
                },
              },
            },
            {
              $inc: { "variants.$.stock": -orderedVar.qty },
            },
            { session },
          );

          if (stockUpdate.modifiedCount === 0) {
            throw new Error(
              `Stock update failed for "${data.name}". Please refresh and try again.`,
            );
          }
        }

        // Re-fetch product to recalculate total overall stock
        const updatedProd = await Product.findById(productId).session(session);
        updatedProd.stock = updatedProd.variants.reduce(
          (sum, v) => sum + (Number(v.stock) || 0),
          0,
        );
        await updatedProd.save({ session });
      } else {
        const currentStock = Number(product.stock) || 0;
        if (currentStock < data.totalQty) {
          throw new Error(
            `Oops! Someone just bought the last ${data.name}. Please lower the quantity or remove the item from your cart.`,
          );
        }

        const singleStockUpdate = await Product.updateOne(
          { _id: productId, stock: { $gte: data.totalQty } },
          { $inc: { stock: -data.totalQty } },
          { session },
        );

        if (singleStockUpdate.modifiedCount === 0) {
          throw new Error(
            `Stock update failed for "${data.name}". Please refresh and try again.`,
          );
        }
      }

      // Create Audit Trail Log
      await InventoryLog.create(
        [
          {
            productId,
            productName: data.name,
            change: -data.totalQty,
            reason: "Order Placement",
            performedBy: `Order ${orderRef}`,
          },
        ],
        { session },
      );
    }

    newOrder.isStockReduced = true;
    await newOrder.save({ session });

    // Commit transaction BEFORE executing external network calls (Email API)
    await session.commitTransaction();

    // --- DISPATCH EMAIL (Non-blocking transaction-wise) ---
    if (resolvedEmail && resolvedEmail.includes("@")) {
      const formattedAddress =
        [
          shippingAddress?.street || shippingAddress?.address,
          shippingAddress?.city,
          shippingAddress?.postalCode,
        ]
          .filter(Boolean)
          .join(", ") || "N/A";

      const emailPayload = {
        orderId: newOrder._id.toString().slice(-6).toUpperCase(),
        customerName: customerName,
        customerEmail: resolvedEmail,
        customerPhone: phone || shippingAddress?.phone || "N/A",
        shippingAddress: formattedAddress,
        totalAmount: normalizedTotal,
        paymentMethod: paymentMethod,
        items: newOrder.items.log
          ? newOrder.items.map((i) => ({
              name: i.productName,
              quantity: i.quantity,
              price: i.price,
              variantName:
                i.variant?.name !== "Default" ? i.variant?.name : null,
              size: i.variant?.size !== "N/A" ? i.variant?.size : null,
              image: i.variant?.image || null,
              note: i.note || null,
            }))
          : items.map((i) => ({
              name: i.productName || i.name,
              quantity: i.quantity,
              price: i.price,
              variantName: i.variant?.name || i.color || null,
              size: i.variant?.size || i.size || null,
              image: i.variant?.image || i.imageUrl || i.image || null,
              note: i.note || null,
            })),
        isStatusUpdate: false,
      };

      try {
        const mailResult = await sendOrderEmail({
          to: resolvedEmail,
          orderData: emailPayload,
        });

        if (!mailResult?.success) {
          console.error("⚠️ Order email failed to send:", mailResult?.error);
        } else {
          console.log(`✅ Order email sent successfully to: ${resolvedEmail}`);
        }
      } catch (mailErr) {
        console.error(
          "❌ Unexpected order email dispatch error:",
          mailErr.message,
        );
      }
    } else {
      console.warn(
        `⚠️ No valid email address found for Order ID: ${newOrder._id}. Confirmation email skipped.`,
      );
    }

    // Revalidate paths for Next.js cache updating
    revalidatePath("/admin/products");
    revalidatePath("/admin/orders");
    revalidatePath("/dashboard/orders");
    revalidatePath("/products");
    revalidatePath("/");

    return { success: true, orderId: newOrder._id.toString() };
  } catch (error) {
    try {
      await session.abortTransaction();
    } catch (e) {
      // Transaction already aborted
    }
    console.error("CREATE ORDER ERROR:", error);
    return { success: false, message: error.message };
  } finally {
    session.endSession();
  }
}

export async function updateOrderStatus(
  orderId,
  newStatus,
  trackingNumber = "",
) {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    await dbConnect();
    const order = await Order.findById(orderId)
      .populate("user", "email name")
      .session(session);
    if (!order) {
      await session.abortTransaction();
      return { success: false, message: "Order not found" };
    }

    const oldStatus = order.status;
    const orderTag = order._id.toString().slice(-6).toUpperCase();

    let notifyTitle = "Order Updated";
    let notifyMessage = `The status of your Order #${orderTag} is now ${newStatus}.`;

    if (newStatus === "Payment Received") {
      notifyTitle = "Payment Confirmed! 💳";
      notifyMessage = `We have verified and received the payment for Order #${orderTag}.`;
      order.paymentStatus = "Paid";
      order.dueAmount = 0;
      order.paidAmount = order.totalAmount;
    } else if (newStatus === "Shipped") {
      notifyTitle = "Order Shipped! 🚚";
      notifyMessage = `Good news! Your order #${orderTag} is on the way. ${trackingNumber ? `Track: ${trackingNumber}` : ""}`;
      if (trackingNumber) order.trackingNumber = trackingNumber;
    } else if (newStatus === "Delivered") {
      notifyTitle = "Package Delivered! ✨";
      notifyMessage = `Your order #${orderTag} has been successfully delivered.`;
      order.paymentStatus = "Paid";
      order.dueAmount = 0;
      order.paidAmount = order.totalAmount;
    } else if (newStatus === "Cancelled") {
      notifyTitle = "Order Cancelled ❌";
      notifyMessage = `Your order #${orderTag} has been cancelled.`;
    }

    // Stock Restoration on Cancellation
    if (
      newStatus === "Cancelled" &&
      oldStatus !== "Cancelled" &&
      order.isStockReduced
    ) {
      const orderRef = `Cancel #${orderTag}`;
      for (const item of order.items) {
        if (!item.product) continue;
        const product = await Product.findById(item.product).session(session);
        if (!product) continue;

        const itemQty = Number(item.quantity) || 0;

        if (
          product.hasVariants &&
          (item.variant?.variantId || item.variant?._id)
        ) {
          const targetId = (
            item.variant.variantId || item.variant._id
          ).toString();
          let target = product.variants.find(
            (v) => v._id && v._id.toString() === targetId,
          );

          if (!target && typeof product.variants.id === "function") {
            target = product.variants.id(targetId);
          }

          if (!target && item.sku && item.sku !== "N/A") {
            target = product.variants.find(
              (v) => v.sku && v.sku.trim() === item.sku.trim(),
            );
          }

          if (target) {
            await Product.updateOne(
              { _id: product._id, "variants._id": target._id },
              { $inc: { "variants.$.stock": itemQty } },
              { session },
            );

            const updatedProd = await Product.findById(product._id).session(
              session,
            );
            updatedProd.stock = updatedProd.variants.reduce(
              (sum, v) => sum + (Number(v.stock) || 0),
              0,
            );
            await updatedProd.save({ session });
          }
        } else {
          await Product.updateOne(
            { _id: product._id },
            { $inc: { stock: itemQty } },
            { session },
          );
        }

        await InventoryLog.create(
          [
            {
              productId: product._id,
              productName: product.name,
              change: itemQty,
              reason: "Order Cancellation",
              performedBy: orderRef,
            },
          ],
          { session },
        );
      }
      order.isStockReduced = false;
    }

    order.status = newStatus;
    await order.save({ session });

    if (
      (newStatus === "Delivered" || newStatus === "Payment Received") &&
      order.user
    ) {
      await syncVIPStatus(order.user._id || order.user, session);
    }

    await session.commitTransaction();

    // Multi-level email resolution on status update
    const userEmail = order.user?.email || order.shippingAddress?.email || "";
    const userName =
      order.user?.name ||
      order.shippingAddress?.fullName ||
      order.shippingAddress?.name ||
      "Valued Customer";

    // --- STATUS UPDATE EMAIL DISPATCH (NON-BLOCKING) ---
    if (userEmail && userEmail.includes("@")) {
      try {
        const mailResult = await sendOrderEmail({
          to: userEmail,
          orderData: {
            orderId: orderTag,
            customerName: userName,
            newStatus: newStatus,
            statusTitle: notifyTitle,
            statusMessage: notifyMessage,
            trackingNumber: trackingNumber,
            totalAmount: order.totalAmount,
            paymentMethod: order.paymentMethod,
            items: order.items.map((i) => ({
              name: i.productName,
              quantity: i.quantity,
              price: i.price,
            })),
            isStatusUpdate: true,
          },
        });

        if (!mailResult?.success) {
          console.error("❌ Status update email failed:", mailResult?.error);
        } else {
          console.log(`✅ Status update email sent to: ${userEmail}`);
        }
      } catch (err) {
        console.error("❌ Status update email exception:", err.message);
      }
    }

    revalidatePath("/admin/products");
    revalidatePath("/admin/orders");
    revalidatePath("/dashboard/orders");
    revalidatePath("/products");
    revalidatePath("/");

    return { success: true, order: JSON.parse(JSON.stringify(order)) };
  } catch (error) {
    try {
      await session.abortTransaction();
    } catch (e) {
      // Transaction already aborted
    }
    return {
      success: false,
      message: "Failed to update status: " + error.message,
    };
  } finally {
    session.endSession();
  }
}

export async function deleteOrder(orderId) {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    await dbConnect();
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      await session.abortTransaction();
      return { success: false, error: "Order not found" };
    }

    // Restore stock if the order had reduced stock
    if (order.isStockReduced && order.status !== "Cancelled") {
      const orderTag = order._id.toString().slice(-6).toUpperCase();
      const orderRef = `Deletion #${orderTag}`;

      for (const item of order.items) {
        if (!item.product) continue;
        const product = await Product.findById(item.product).session(session);
        if (!product) continue;

        const itemQty = Number(item.quantity) || 0;

        if (
          product.hasVariants &&
          (item.variant?.variantId || item.variant?._id)
        ) {
          const targetId = (
            item.variant.variantId || item.variant._id
          ).toString();
          let target = product.variants.find(
            (v) => v._id && v._id.toString() === targetId,
          );

          if (!target && typeof product.variants.id === "function") {
            target = product.variants.id(targetId);
          }

          if (!target && item.sku && item.sku !== "N/A") {
            target = product.variants.find(
              (v) => v.sku && v.sku.trim() === item.sku.trim(),
            );
          }

          if (target) {
            await Product.updateOne(
              { _id: product._id, "variants._id": target._id },
              { $inc: { "variants.$.stock": itemQty } },
              { session },
            );

            const updatedProd = await Product.findById(product._id).session(
              session,
            );
            updatedProd.stock = updatedProd.variants.reduce(
              (sum, v) => sum + (Number(v.stock) || 0),
              0,
            );
            await updatedProd.save({ session });
          }
        } else {
          await Product.updateOne(
            { _id: product._id },
            { $inc: { stock: itemQty } },
            { session },
          );
        }

        await InventoryLog.create(
          [
            {
              productId: product._id,
              productName: product.name,
              change: itemQty,
              reason: "Order Deletion",
              performedBy: orderRef,
            },
          ],
          { session },
        );
      }
    }

    const userId = order.user;
    await Order.findByIdAndDelete(orderId).session(session);

    if (userId) await syncVIPStatus(userId, session);

    await session.commitTransaction();

    revalidatePath("/admin/products");
    revalidatePath("/admin/orders");
    revalidatePath("/dashboard/orders");
    revalidatePath("/products");
    revalidatePath("/");

    return { success: true };
  } catch (error) {
    try {
      await session.abortTransaction();
    } catch (e) {}
    return { success: false, error: "Database error: " + error.message };
  } finally {
    session.endSession();
  }
}

export async function syncVIPStatus(userId, session = null) {
  try {
    await dbConnect();
    const targetUserId =
      typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId;

    const aggregateQuery = Order.aggregate([
      {
        $match: {
          user: targetUserId,
          status: { $in: ["Delivered", "Payment Received"] },
        },
      },
      { $group: { _id: null, total: { $sum: "$totalAmount" } } },
    ]);

    if (session) aggregateQuery.session(session);

    const stats = await aggregateQuery;
    const totalSpent = stats.length > 0 ? stats[0].total : 0;
    const isVIP = totalSpent >= 10000;

    await User.findByIdAndUpdate(
      userId,
      { totalSpent, isVIP },
      session ? { session } : {},
    );
    return { success: true, totalSpent, isVIP };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function getDashboardStats(period = "all") {
  try {
    await dbConnect();
    let startDate = new Date(0);
    const now = new Date();
    if (period === "7days")
      startDate = new Date(now.setDate(now.getDate() - 7));
    else if (period === "30days")
      startDate = new Date(now.setDate(now.getDate() - 30));
    else if (period === "year")
      startDate = new Date(now.setFullYear(now.getFullYear() - 1));

    const totalUsers = await User.countDocuments();

    const financialData = await Order.aggregate([
      {
        $match: {
          status: { $ne: "Cancelled" },
          createdAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: null,
          grossRevenue: { $sum: "$totalAmount" },
          totalMfsFees: { $sum: { $ifNull: ["$mobileBankingFee", 0] } },
          totalDeliveryCharges: { $sum: { $ifNull: ["$deliveryCharge", 0] } },
          orderCount: { $sum: 1 },
        },
      },
    ]);

    const financials = financialData[0] || {
      grossRevenue: 0,
      totalMfsFees: 0,
      totalDeliveryCharges: 0,
      orderCount: 0,
    };

    let conversionRate = 0;
    if (totalUsers > 0) {
      conversionRate = Number(
        ((financials.orderCount / totalUsers) * 100).toFixed(1),
      );
    }

    return {
      success: true,
      stats: {
        totalRevenue: financials.grossRevenue,
        netRevenue:
          financials.grossRevenue -
          financials.totalMfsFees -
          financials.totalDeliveryCharges,
        gatewayCosts: financials.totalMfsFees,
        deliveryCosts: financials.totalDeliveryCharges,
        orderCount: financials.orderCount,
        totalUsers: totalUsers || 0,
        conversionRate: conversionRate || 0,
      },
    };
  } catch (error) {
    return { success: false };
  }
}

export async function getAllOrders(
  page = 1,
  limit = 10,
  search = "",
  status = "All",
  sortBy = "new-old",
) {
  try {
    const conn = await dbConnect();
    const db = conn.connection.db;
    const collection = db.collection("orders");

    const query = {};

    // 1. Status Filter
    if (status && status !== "All") {
      const cleanStatus = String(status).trim();
      query.status = {
        $in: [
          cleanStatus,
          cleanStatus.toLowerCase(),
          cleanStatus.charAt(0).toUpperCase() +
            cleanStatus.slice(1).toLowerCase(),
          cleanStatus.toUpperCase(),
        ],
      };
    }

    // 2. Search Filter
    if (search) {
      const isObjectId = /^[0-9a-fA-F]{24}$/.test(search);
      if (isObjectId) {
        query._id = new mongoose.Types.ObjectId(search);
      } else {
        const safeSearch = String(search).trim();
        query.$or = [
          { "shippingAddress.name": { $regex: safeSearch, $options: "i" } },
          { "shippingAddress.fullName": { $regex: safeSearch, $options: "i" } },
          { "shippingAddress.phone": { $regex: safeSearch, $options: "i" } },
        ];
      }
    }

    // 3. Sorting
    let sortOption = { createdAt: -1 };
    if (sortBy === "old-new") sortOption = { createdAt: 1 };
    else if (sortBy === "high-low") sortOption = { totalAmount: -1 };
    else if (sortBy === "low-high") sortOption = { totalAmount: 1 };

    const safeLimit = Math.max(1, Number(limit) || 10);
    const safePage = Math.max(1, Number(page) || 1);
    const skip = (safePage - 1) * safeLimit;

    // 4. Ultra-fast native execution (Bypasses Mongoose schema overhead completely)
    const [orders, total] = await Promise.all([
      collection
        .find(query)
        .sort(sortOption)
        .skip(skip)
        .limit(safeLimit)
        .project({
          totalAmount: 1,
          paidAmount: 1,
          dueAmount: 1,
          status: 1,
          createdAt: 1,
          trackingNumber: 1,
          shippingAddress: 1,
          items: 1,
          paymentDetails: 1,
          mobileBankingFee: 1,
          user: 1,
        })
        .toArray(),
      collection.countDocuments(query),
    ]);

    // 5. Clean, explicit serialization
    const sanitizedOrders = orders.map((order) => ({
      ...order,
      _id: order._id ? order._id.toString() : "",
      user: order.user ? order.user.toString() : null,
      createdAt: order.createdAt
        ? new Date(order.createdAt).toISOString()
        : null,
      items: order.items?.map((item) => ({
        productName: item.productName,
        quantity: item.quantity,
        price: item.price,
        sku: item.sku,
        variant: item.variant
          ? {
              name: item.variant.name,
              image: item.variant.image,
              size: item.variant.size,
            }
          : null,
      })),
    }));

    return {
      success: true,
      orders: sanitizedOrders,
      totalPages: Math.ceil(total / safeLimit) || 1,
      totalOrders: total,
      statusCounts: {},
    };
  } catch (error) {
    console.error("Native Fetch Orders Error:", error);
    return {
      success: false,
      orders: [],
      totalPages: 0,
      totalOrders: 0,
      statusCounts: {},
    };
  }
}

export async function getOrderById(orderId) {
  try {
    await dbConnect();
    const order = await Order.findById(orderId)
      .populate({
        path: "items.product",
        select: "imageUrl minOrderQuantity",
        model: Product,
      })
      .lean();

    return order ? JSON.parse(JSON.stringify(order)) : null;
  } catch (error) {
    console.error("Get Order Error:", error);
    return null;
  }
}

export async function getUserOrders(userId) {
  try {
    await dbConnect();
    const orders = await Order.find({ user: userId })
      .sort({ createdAt: -1 })
      .populate({
        path: "items.product",
        select: "imageUrl",
        model: Product,
      })
      .lean();

    return JSON.parse(JSON.stringify(orders));
  } catch (error) {
    console.error("User Orders Error:", error);
    return [];
  }
}

export async function getNewOrdersCount() {
  try {
    await dbConnect();
    return await Order.countDocuments({ status: "Pending" });
  } catch (error) {
    return 0;
  }
}

export async function updateOrderPaymentAmount(orderId, newPaidAmount) {
  try {
    await dbConnect();

    const order = await Order.findById(orderId);
    if (!order) {
      return { success: false, error: "Order not found" };
    }

    const total = Number(order.totalAmount) || 0;
    const paid = Number(newPaidAmount) || 0;

    const clampedPaid = Math.max(0, Math.min(paid, total));
    const due = Number((total - clampedPaid).toFixed(2));

    let paymentStatus = "Unpaid";
    if (clampedPaid >= total) {
      paymentStatus = "Paid";
    } else if (clampedPaid > 0) {
      paymentStatus = "Partially Paid";
    }

    // Push history record if the amount actually changed
    if (order.paidAmount !== clampedPaid) {
      if (!order.paymentHistory) order.paymentHistory = [];
      order.paymentHistory.push({
        previousPaid: order.paidAmount || 0,
        newPaid: clampedPaid,
        previousDue: order.dueAmount || 0,
        newDue: due,
        updatedAt: new Date(),
      });
    }

    order.paidAmount = clampedPaid;
    order.dueAmount = due;
    order.paymentStatus = paymentStatus;

    await order.save();

    revalidatePath("/admin/orders");
    revalidatePath("/dashboard/orders");

    return {
      success: true,
      message: "Payment breakdown updated successfully!",
    };
  } catch (error) {
    console.error("Update Payment Amount Error:", error);
    return {
      success: false,
      error: error.message || "Failed to update payment amount",
    };
  }
}

export async function updateOrderTracking(
  orderId,
  trackingInput,
  markAsShipped = true,
) {
  try {
    await dbConnect();

    if (!orderId || !trackingInput) {
      return {
        success: false,
        message: "Order ID and tracking info are required.",
      };
    }

    const cleanInput = String(trackingInput).trim();

    // Automatically extracts consignment ID if a full Pathao URL is pasted
    let extractedTracking = cleanInput;
    if (cleanInput.includes("consignment_id=")) {
      const match = cleanInput.match(/consignment_id=([^&]+)/);
      if (match && match[1]) extractedTracking = match[1];
    } else if (cleanInput.includes("/")) {
      const parts = cleanInput.split("/").filter(Boolean);
      extractedTracking = parts[parts.length - 1];
    }

    const updateFields = {
      trackingNumber: extractedTracking,
    };

    if (markAsShipped) {
      updateFields.status = "Shipped";
    }

    const updatedOrder = await Order.findByIdAndUpdate(
      orderId,
      { $set: updateFields },
      { new: true },
    ).lean();

    if (!updatedOrder) {
      return { success: false, message: "Order not found." };
    }

    revalidatePath("/admin/orders");
    revalidatePath("/dashboard/orders");

    return {
      success: true,
      message: "Pathao tracking saved successfully!",
      trackingNumber: updatedOrder.trackingNumber,
      status: updatedOrder.status,
    };
  } catch (error) {
    console.error("Update Tracking Error:", error);
    return {
      success: false,
      message: "Failed to save tracking information.",
    };
  }
}