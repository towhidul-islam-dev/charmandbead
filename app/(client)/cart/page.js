"use client";

import { useState, useMemo } from "react";
import { useCart } from "@/Context/CartContext";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import {
  TrashIcon,
  MinusIcon,
  PlusIcon,
  ShoppingBagIcon,
  PlusIcon as PlusSmallIcon,
  CheckBadgeIcon,
  CheckIcon,
  PencilSquareIcon,
  XMarkIcon
} from "@heroicons/react/24/outline";

export default function CartPage({ initialItems = [], isAdminPreview = false, user = null }) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const {
    cart: globalCart,
    addToCart,
    updateItemNote,
    deleteSelectedItems,
    clearCart,
  } = useCart();

  // Track which variant item's note drawer is currently open
  const [activeNoteKey, setActiveNoteKey] = useState(null);
  const [tempNoteText, setTempNoteText] = useState("");

  // Prioritize globalCart from Context
  const rawCart = useMemo(() => {
    return globalCart.length > 0 ? globalCart : initialItems;
  }, [globalCart, initialItems]);

  // Ensure every item has a reliable uniqueKey, basePrice, variantId, and attached note
  const cart = useMemo(() => {
    return rawCart.map((item) => {
      const pId = item.productId || item._id;
      const vId = item.variantId || item.variant?._id || `${item.color || ""}-${item.size || ""}` || "std";
      const generatedKey = item.uniqueKey || `${pId}-${vId}`;
      const itemPrice = Number(item.price) || 0;

      return {
        ...item,
        productId: pId,
        variantId: item.variantId || item.variant?._id || null,
        uniqueKey: generatedKey,
        basePrice: Number(item.basePrice) || itemPrice,
        note: item.note || "",
      };
    });
  }, [rawCart]);

  // Items are UNSELECTED initially by default
  const [selectedItems, setSelectedItems] = useState([]);

  // Counts ONLY unique actual products (ignores variant duplicates)
  const totalCartItemCount = useMemo(() => {
    const uniqueProductIds = new Set(cart.map((item) => item.productId));
    return uniqueProductIds.size;
  }, [cart]);

  // Calculate Selected Item Count (for summary display)
  const selectedCount = useMemo(() => {
    return cart
      .filter((item) => selectedItems.includes(item.uniqueKey))
      .reduce((sum, item) => sum + (item.quantity || 1), 0);
  }, [cart, selectedItems]);

  const groupedCart = useMemo(() => {
    const groups = {};
    cart.forEach((item) => {
      const pId = item.productId;
      if (!groups[pId]) {
        groups[pId] = {
          productId: pId,
          name: item.name || item.productName,
          imageUrl: item.imageUrl || item.image,
          variants: [],
        };
      }
      groups[pId].variants.push(item);
    });
    return Object.values(groups);
  }, [cart]);

  const subtotal = useMemo(() => {
    return cart
      .filter((item) => selectedItems.includes(item.uniqueKey))
      .reduce((sum, item) => sum + item.price * item.quantity, 0);
  }, [cart, selectedItems]);

  const vipDiscountAmount = useMemo(
    () => (user?.isVIP && subtotal > 0 ? subtotal * 0.05 : 0),
    [user, subtotal]
  );
  const finalTotal = subtotal - vipDiscountAmount;

  const isAllSelected = useMemo(() => {
    return cart.length > 0 && cart.every((item) => selectedItems.includes(item.uniqueKey));
  }, [cart, selectedItems]);

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedItems([]);
    } else {
      setSelectedItems(cart.map((item) => item.uniqueKey));
    }
  };

  const toggleSelect = (uniqueKey) => {
    setSelectedItems((prev) =>
      prev.includes(uniqueKey) ? prev.filter((id) => id !== uniqueKey) : [...prev, uniqueKey]
    );
  };

  const toggleProductGroup = (variants) => {
    const keys = variants.map((v) => v.uniqueKey);
    const allSelected = keys.every((k) => selectedItems.includes(k));
    if (allSelected) {
      setSelectedItems((prev) => prev.filter((k) => !keys.includes(k)));
    } else {
      setSelectedItems((prev) => [...new Set([...prev, ...keys])]);
    }
  };

  const handleQuantityUpdate = (item, deltaDirection) => {
    const moq = Number(item.minOrderQuantity) || 1;
    const currentQty = Number(item.quantity) || 1;
    const availableStock = Number(item.stock) || 0;
    const actualDelta = deltaDirection * moq; 
    let newQty = currentQty + actualDelta;

    if (newQty > availableStock) {
      toast.error(`Stock limit reached! Only ${availableStock} units available.`, {
        style: {
          borderRadius: "12px",
          background: "#3E442B",
          color: "#FFFFFF",
          fontSize: "12px",
          fontWeight: "700"
        }
      });
      return;
    }

    if (newQty < moq) return;

    addToCart(item, actualDelta);
  };

  const handleDeleteItem = (uniqueKey) => {
    deleteSelectedItems([uniqueKey]);
    setSelectedItems((prev) => prev.filter((id) => id !== uniqueKey));
  };

  // Note Handlers
  const handleOpenNote = (variant) => {
    setActiveNoteKey(variant.uniqueKey);
    setTempNoteText(variant.note || "");
  };

  const handleSaveNote = (uniqueKey) => {
    updateItemNote(uniqueKey, tempNoteText);
    setActiveNoteKey(null);
    toast.success("Note saved for this item!", {
      style: {
        borderRadius: "12px",
        background: "#3E442B",
        color: "#FFFFFF",
        fontSize: "12px",
        fontWeight: "700"
      }
    });
  };

  const handleCheckout = () => {
    if (selectedItems.length === 0 || isPending) return;
    setIsPending(true); 
    try {
const itemsToPurchase = cart
  .filter((item) => selectedItems.includes(item.uniqueKey))
  .map((item) => {
    const img = item.imageUrl || item.image || item.variant?.image || null;

    // 1. Do NOT fall back to item._id (which can be the parent product ID)
    const resolvedVariantId =
      item.variantId ||
      item.variant?._id ||
      item.variant?.variantId ||
      null;

    const itemPrice = Number(item.price) || 0;
    const resolvedBasePrice = Number(item.basePrice) || itemPrice;
    const pId = item.productId || item._id;
    const vId = resolvedVariantId || `${item.color || ""}-${item.size || ""}` || "std";
    const resolvedUniqueKey = item.uniqueKey || `${pId}-${vId}`;
    const resolvedSku = item.sku || item.variant?.sku || "";
    const resolvedColor = item.color || item.variant?.color || "";
    const resolvedSize = item.size || item.variant?.size || "N/A";

    return {
      ...item,
      productId: pId,
      variantId: resolvedVariantId,
      sku: resolvedSku,
      color: resolvedColor,
      size: resolvedSize,
      uniqueKey: resolvedUniqueKey,
      quantity: Number(item.quantity) || 1,
      price: itemPrice,
      basePrice: resolvedBasePrice,
      note: item.note || "",
      variantImage: img,
      image: img,
      variant: {
        ...(typeof item.variant === "object" ? item.variant : {}),
        _id: resolvedVariantId,
        variantId: resolvedVariantId,
        name:
          typeof item.variant === "string"
            ? item.variant
            : item.variant?.name || resolvedColor || "Default",
        color: resolvedColor,
        size: resolvedSize,
        sku: resolvedSku,
        image: img,
      },
    };
  });

      localStorage.setItem("checkoutItems", JSON.stringify(itemsToPurchase));
      localStorage.setItem("purchasedKeys", JSON.stringify(selectedItems));
      
      router.push("/dashboard/checkout");
    } catch (err) {
      console.error("CHECKOUT_PREP_ERROR:", err);
      setIsPending(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-20">
        <div className="bg-[#FBB6E6]/20 p-8 rounded-full mb-4">
          <ShoppingBagIcon className="w-16 h-16 mx-auto text-[#EA638C]" />
        </div>
        <h2 className="mb-2 text-2xl italic font-bold font-serif text-[#3E442B] uppercase">Your Bag is Empty</h2>
        <Link 
          href="/products" 
          className="px-8 py-3 mt-4 text-[10px] font-black tracking-widest text-white uppercase bg-[#3E442B] rounded-2xl hover:bg-[#EA638C] transition-all shadow-md hover:shadow-lg"
        >
          Explore Products
        </Link>
      </div>
    );
  }

  return (
    <div className={`w-full bg-[#FAFAFA] ${!isAdminPreview ? 'min-h-screen pt-32 pb-20 px-4' : 'p-2'}`}>
      
      {/* Custom Styles for Full-Width Traversing Gradient Object Animation & Pulse */}
      <style jsx global>{`
        @keyframes traverseGradient {
          0% { transform: translateX(-120%); }
          50% { transform: translateX(120%); }
          100% { transform: translateX(-120%); }
        }
        .animate-traverse-gradient {
          animation: traverseGradient 7s ease-in-out infinite;
        }

        @keyframes vibrantPulse {
          0%, 100% {
            transform: scale(1);
            box-shadow: 0 8px 32px 0 rgba(234, 99, 140, 0.25), inset 0 0 15px rgba(251, 182, 230, 0.4);
            border-color: rgba(234, 99, 140, 0.8);
          }
          50% {
            transform: scale(1.012);
            box-shadow: 0 14px 45px 0 rgba(234, 99, 140, 0.45), inset 0 0 25px rgba(251, 182, 230, 0.8);
            border-color: rgba(234, 99, 140, 1);
          }
        }
        .animate-vibrant-pulse {
          animation: vibrantPulse 2.5s ease-in-out infinite;
        }
      `}</style>

      {/* Sticky iPhone Glass Effect Banner with Full-Width Traversing Gradient Object & Pulse */}
      <div className="sticky top-20 z-40 mx-auto max-w-7xl mb-8 px-4">
        <div className="relative overflow-hidden p-4 bg-white/70 backdrop-blur-2xl border-2 border-[#EA638C] rounded-3xl animate-vibrant-pulse shadow-xl flex items-center justify-center text-center">
          
          {/* Gradient Color Object Traversing Complete Width */}
          <div className="absolute inset-y-0 left-0 w-full overflow-hidden pointer-events-none opacity-60 filter blur-xl">
            <div className="absolute top-0 bottom-0 w-64 bg-gradient-to-r from-[#FBB6E6] via-[#EA638C] to-[#3E442B]/30 rounded-full animate-traverse-gradient"></div>
          </div>

          <p className="relative z-10 text-xs font-black tracking-wide text-[#3E442B] uppercase drop-shadow-sm">
            ✨ If you need to add a hook with any charm just add a text note under that specific item. ✨
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-7xl">
        {/* Header Controls */}
        <div className="flex flex-col items-start justify-between gap-4 mb-10 md:flex-row md:items-end">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <h1 className="text-4xl italic font-bold font-serif tracking-tighter text-[#3E442B] uppercase">My Bag</h1>
              <span className="bg-[#FBB6E6] text-[#3E442B] text-xs font-black px-3 py-1 rounded-full shadow-sm">
                {totalCartItemCount} {totalCartItemCount === 1 ? 'Product' : 'Products'}
              </span>
            </div>
            <p className="text-[10px] font-bold text-[#EA638C] uppercase tracking-widest">Wholesale Tiers Applied Automatically</p>
          </div>
          
          <div className="flex items-center gap-3">
            <button 
              onClick={toggleSelectAll} 
              className="bg-white border border-[#3E442B]/10 text-[#3E442B] px-5 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:border-[#EA638C] hover:text-[#EA638C] transition-all shadow-sm flex items-center gap-2"
            >
              <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors ${isAllSelected ? 'bg-[#3E442B] border-[#3E442B]' : 'border-[#3E442B]/30'}`}>
                {isAllSelected && <CheckIcon className="w-2.5 h-2.5 text-white stroke-[3px]" />}
              </div>
              {isAllSelected ? "Deselect All" : "Select All"}
            </button>

            <button 
              onClick={() => confirm("Empty entire cart?") && clearCart()} 
              className="bg-white border border-[#3E442B]/10 text-[#EA638C] px-5 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-[#EA638C]/10 hover:border-[#EA638C]/30 transition-all shadow-sm"
            >
              Clear All
            </button>
          </div>
        </div>

        <div className="grid gap-10 lg:grid-cols-3">
          {/* Cart Items List */}
          <div className="space-y-8 lg:col-span-2">
            {groupedCart.map((product) => (
              <div key={product.productId} className="bg-white rounded-[2.5rem] shadow-sm border border-gray-100 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 border-b border-gray-100 md:px-8 bg-gray-50/80">
                  <div className="flex items-center gap-4">
                    <input 
                      type="checkbox" 
                      className="w-5 h-5 cursor-pointer accent-[#3E442B]"
                      checked={product.variants.length > 0 && product.variants.every((v) => selectedItems.includes(v.uniqueKey))}
                      onChange={() => toggleProductGroup(product.variants)}
                    />
                    <div>
                      <h2 className="text-sm italic font-bold font-serif leading-none text-[#3E442B] uppercase">{product.name}</h2>
                      <p className="text-[9px] font-bold text-[#3E442B]/40 uppercase mt-1">Bulk Selection</p>
                    </div>
                  </div>
                  <Link 
                    href={`/products/${product.productId}`} 
                    className="flex items-center gap-2 px-5 py-2.5 bg-[#3E442B] text-white rounded-xl hover:bg-[#EA638C] transition-all shadow-md"
                  >
                    <PlusSmallIcon className="w-3.5 h-3.5 stroke-[4px]" />
                    <span className="text-[9px] font-black uppercase tracking-[0.1em]">Add More Variants</span>
                  </Link>
                </div>

                <div className="divide-y divide-gray-50">
                  {product.variants.map((variant) => {
                    const isSelected = selectedItems.includes(variant.uniqueKey);
                    const moq = Number(variant.minOrderQuantity) || 1;
                    const totalStock = Number(variant.stock) || 0;
                    const isMaxed = variant.quantity >= totalStock;
                    const isLowStock = totalStock - variant.quantity <= moq && !isMaxed;
                    const isDiscounted = variant.price < (variant.basePrice || variant.price);
                    const isEditingNote = activeNoteKey === variant.uniqueKey;

                    return (
                      <div key={variant.uniqueKey} className={`p-4 md:p-6 md:px-8 transition-all duration-500 ${isSelected ? 'bg-[#EA638C]/5' : ''}`}>
                        <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
                          
                          {/* Item info & checkbox */}
                          <div className="flex items-center w-full gap-3 md:gap-4 md:w-auto">
                            <input 
                              type="checkbox" 
                              className="w-4 h-4 accent-[#EA638C] cursor-pointer shrink-0" 
                              checked={isSelected} 
                              onChange={() => toggleSelect(variant.uniqueKey)} 
                            />
                            <div className="relative w-16 h-16 overflow-hidden bg-white border border-gray-100 shadow-sm rounded-2xl shrink-0">
                              <img src={variant.imageUrl || variant.image} className="object-cover w-full h-full" alt={variant.color || "Variant"} />
                            </div>
                            <div className="flex flex-col">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-black uppercase text-[#3E442B] italic">{variant.color}</span>
                                <span className="text-[10px] font-black text-[#FBB6E6]">/</span>
                                <span className="text-[10px] font-black uppercase text-[#3E442B]">{variant.size}</span>
                              </div>

                              {isDiscounted && (
                                <div className="flex items-center gap-1 mt-1 animate-bounce">
                                  <CheckBadgeIcon className="w-3 h-3 text-[#3E442B]" />
                                  <span className="text-[8px] font-black text-[#3E442B] uppercase tracking-tighter bg-[#FBB6E6] px-1.5 py-0.5 rounded">Wholesale Applied</span>
                                </div>
                              )}

                              <div className={`mt-2 flex items-center gap-2 px-3 py-1 rounded-full w-fit transition-all duration-300 shadow-sm
                                ${isMaxed ? 'bg-[#3E442B] text-[#FBB6E6]' : 
                                  isLowStock ? 'bg-[#EA638C]/10 text-[#EA638C] border border-[#EA638C]/20' : 
                                  'bg-[#FBB6E6]/30 text-[#3E442B] border border-[#FBB6E6]/50'}`}>
                                <span className="text-[9px] font-black uppercase tracking-widest whitespace-nowrap">
                                  {isMaxed ? 'Stock Limit Reached' : `${totalStock} in Stock`}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Controls, Pricing & Delete Button */}
                          <div className="flex items-center justify-between w-full gap-4 pt-2 border-t border-gray-100 md:w-auto md:gap-8 md:pt-0 md:border-t-0">
                            
                            {/* Quantity buttons */}
                            <div className="flex items-center gap-3 bg-white border border-[#3E442B]/10 rounded-xl p-1.5 px-3 md:px-4 shadow-sm">
                              <button 
                                onClick={() => handleQuantityUpdate(variant, -1)} 
                                disabled={variant.quantity <= moq} 
                                className="p-1 text-[#3E442B] hover:text-[#EA638C] disabled:opacity-20 transition-colors"
                              >
                                <MinusIcon className="w-4 h-4 stroke-[3px]" />
                              </button>
                              
                              <span className="w-6 text-sm font-black text-center text-[#3E442B]">{variant.quantity}</span>
                              
                              <button 
                                onClick={() => handleQuantityUpdate(variant, 1)} 
                                disabled={variant.quantity + moq > variant.stock} 
                                className="p-1 text-[#3E442B] hover:text-[#EA638C] disabled:opacity-20 transition-colors"
                              >
                                <PlusIcon className="w-4 h-4 stroke-[3px]" />
                              </button>
                            </div>

                            {/* Price */}
                            <div className="text-right">
                              <div className="flex flex-col">
                                {isDiscounted && (
                                  <span className="text-[10px] text-[#3E442B]/40 line-through font-bold">
                                    ৳{(variant.basePrice * variant.quantity).toLocaleString()}
                                  </span>
                                )}
                                <p className={`text-base italic font-bold font-serif tracking-tighter ${isDiscounted ? 'text-[#EA638C]' : 'text-[#3E442B]'}`}>
                                  ৳{(variant.price * variant.quantity).toLocaleString()}
                                </p>
                              </div>
                              <p className="text-[8px] text-[#3E442B]/40 font-bold uppercase tracking-widest">Sub-Total</p>
                            </div>

                            {/* Delete Button */}
                            <button 
                              onClick={() => handleDeleteItem(variant.uniqueKey)} 
                              className="p-2 text-[#3E442B]/40 transition-all hover:text-[#EA638C] hover:bg-[#EA638C]/10 rounded-xl shrink-0"
                              title="Remove item"
                            >
                              <TrashIcon className="w-5 h-5 stroke-[2px]" />
                            </button>

                          </div>

                        </div>

                        {/* --- ADD NOTE BUTTON & DRAWER SECTION --- */}
                        <div className="mt-4 pt-3 border-t border-gray-100/80 flex flex-col gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleOpenNote(variant)}
                              className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-black tracking-wider uppercase bg-white border border-[#3E442B]/15 text-[#3E442B] rounded-xl hover:border-[#EA638C] hover:text-[#EA638C] transition-all shadow-sm"
                            >
                              <PencilSquareIcon className="w-3.5 h-3.5 text-[#EA638C]" />
                              <span>{variant.note ? "Edit Note" : "+ Add Note"}</span>
                            </button>

                            {variant.note && !isEditingNote && (
                              <span className="text-[11px] font-medium text-[#3E442B] bg-[#FBB6E6]/30 px-3 py-1 rounded-xl border border-[#FBB6E6]/60 truncate max-w-xs">
                                Note: {variant.note}
                              </span>
                            )}
                          </div>

                          {/* Note Input Drawer */}
                          {isEditingNote && (
                            <div className="p-3 bg-gray-50/90 rounded-2xl border border-[#FBB6E6] flex flex-col gap-2 mt-2 shadow-inner">
                              <div className="flex items-center justify-between">
                                <span className="text-[9px] font-black uppercase tracking-widest text-[#3E442B]">Special Instructions for this Item</span>
                                <button onClick={() => setActiveNoteKey(null)} className="text-gray-400 hover:text-gray-600">
                                  <XMarkIcon className="w-4 h-4" />
                                </button>
                              </div>
                              <textarea
                                value={tempNoteText}
                                onChange={(e) => setTempNoteText(e.target.value)}
                                placeholder="E.g., Custom engraving name, specific wire thickness, or gift wrapping..."
                                rows={2}
                                className="w-full text-xs p-2.5 bg-white border border-gray-200 rounded-xl focus:outline-none focus:border-[#EA638C] resize-none"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={() => setActiveNoteKey(null)}
                                  className="px-3 py-1.5 text-[9px] font-black uppercase text-gray-500 hover:bg-gray-200 rounded-lg transition-colors"
                                >
                                  Cancel
                                </button>
                                <button
                                  onClick={() => handleSaveNote(variant.uniqueKey)}
                                  className="px-4 py-1.5 text-[9px] font-black uppercase bg-[#3E442B] text-white rounded-lg hover:bg-[#EA638C] transition-colors shadow-sm"
                                >
                                  Save Note
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                        {/* ------------------------------------------- */}

                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Bag Summary */}
          <div className="lg:col-span-1">
            <div className="bg-white p-8 rounded-[3rem] shadow-2xl border border-gray-50 sticky top-32">
              <h2 className="mb-8 text-xl italic font-bold font-serif tracking-tighter text-[#3E442B] uppercase">Bag Summary</h2>
              <div className="mb-8 space-y-5">
                <div className="flex justify-between text-[10px] font-black text-[#3E442B]/50 uppercase tracking-[0.2em]">
                  <span>Selected Variants ({selectedCount})</span>
                  <span className="text-[#3E442B]">৳{subtotal.toLocaleString()}</span>
                </div>
                
                {user?.isVIP && (
                  <div className="flex justify-between text-[10px] font-black text-[#EA638C] uppercase tracking-[0.2em] bg-[#FBB6E6]/30 p-2.5 rounded-xl border border-[#FBB6E6]/50">
                    <span>VIP Member (5%)</span>
                    <span>- ৳{vipDiscountAmount.toLocaleString()}</span>
                  </div>
                )}

                <div className="flex items-baseline justify-between pt-6 border-t border-gray-100">
                  <span className="text-sm italic font-bold font-serif text-[#3E442B] uppercase">Net Amount</span>
                  <span className="text-4xl italic font-bold font-serif tracking-tighter text-[#3E442B]">৳{finalTotal.toLocaleString()}</span>
                </div>
              </div>

              <button 
                onClick={handleCheckout} 
                disabled={selectedItems.length === 0 || isPending} 
                className={`w-full py-5 rounded-[2rem] font-black uppercase tracking-[0.2em] text-[11px] shadow-xl transition-all active:scale-95 flex items-center justify-center gap-2
                  ${isPending ? 'bg-[#3E442B]/50 text-white cursor-wait' : 'bg-[#3E442B] hover:bg-[#EA638C] text-white'} 
                  ${selectedItems.length === 0 ? 'opacity-30 cursor-not-allowed' : 'opacity-100'}`}
              >
                {isPending ? "Processing..." : selectedItems.length === 0 ? "Select Items" : "Go to Checkout"}
              </button>

              <p className="mt-6 text-[8px] text-center text-[#3E442B]/50 font-bold uppercase tracking-widest">
                Wholesale discounts and stock are reserved for 15 minutes.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}