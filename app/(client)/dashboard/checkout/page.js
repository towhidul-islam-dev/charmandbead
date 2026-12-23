"use client";

import { useState, useEffect, useMemo } from "react";
import { useCart } from "@/Context/CartContext";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { createOrder } from "@/actions/order";
import { getUserAddress, setDefaultAddress } from "@/actions/userActions";
import { sanitizeBDPhone, isValidBDPhone } from "@/lib/phoneUtils";
import toast from "react-hot-toast";
import Link from "next/link";
import {
  MapPin,
  CreditCard,
  ShieldCheck,
  Loader2,
  Phone,
  Truck,
  Info,
  ChevronRight,
  BadgePercent,
  QrCode,
  ShoppingBag,
  CheckCircle2,
  ArrowRight,
  Clock,
  Upload,
  X,
  Sparkles,
  Smartphone,
  Hash,
  ImageIcon,
  User,
  Scan,
  Maximize2,
  Check,
  Star,
  Plus,
} from "lucide-react";

const INSIDE_DHAKA_THANAS = [
  "Adabor",
  "Azimpur",
  "Badda",
  "Banani",
  "Banglamotor",
  "Baridhara",
  "Bashundhara",
  "Cantonment",
  "Dhanmondi",
  "Farmgate",
  "Gulshan",
  "Hazaribagh",
  "Jatrabari",
  "Kafrul",
  "Kalabagan",
  "Khilgaon",
  "Khilkhet",
  "Kotwali",
  "Lalbagh",
  "Mirpur",
  "Mohakhali",
  "Mohammadpur",
  "Motijheel",
  "New Market",
  "Pallabi",
  "Paltan",
  "Ramna",
  "Rampura",
  "Sabujbagh",
  "Savar",
  "Tejgaon",
  "Uttara",
  "Uttarkhan",
  "Dakshinkhan",
];
const DHAKA_SUBURBAN_THANAS = ["Dhamrai", "Keraniganj", "Nawabganj", "Dohar"];

export default function CheckoutPage() {
  const { cart = [], deleteSelectedItems, clearCart } = useCart();
  const { data: session, status } = useSession();
  const router = useRouter();

  const [checkoutItems, setCheckoutItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);

  // 🟢 Multi-Address Management State on Checkout
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [settingDefaultId, setSettingDefaultId] = useState(null);

  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("COD");
  const [shippingCharge, setShippingCharge] = useState(130);

  // Bangla QR Fields
  const [qrSenderPhone, setQrSenderPhone] = useState("");
  const [qrTxnId, setQrTxnId] = useState("");

  // Payment Screenshot State
  const [paymentScreenshot, setPaymentScreenshot] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");

  // Modal State
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [placedOrderDetails, setPlacedOrderDetails] = useState(null);
  const [showQrModal, setShowQrModal] = useState(false);

  // bKash Copy State
  const [copiedBkash, setCopiedBkash] = useState(false);

  useEffect(() => {
    if (status === "loading") return;

    if (status === "unauthenticated") {
      toast.error("Please login to place an order");
      router.push("/login?callbackUrl=/dashboard/checkout");
      return;
    }

    async function initCheckout() {
      if (showSuccessModal) return;

      const saved = localStorage.getItem("checkoutItems");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.length > 0) {
          setCheckoutItems(parsed);
        } else {
          router.push("/cart");
        }
      } else {
        if (cart.length > 0) {
          setCheckoutItems(cart);
        } else if (!showSuccessModal) {
          router.push("/cart");
          function calculateShippingForAddress(addr) {
            if (!addr) return;

            // 1. If saved address already has a deliveryCharge, use it!
            if (addr.deliveryCharge) {
              setShippingCharge(Number(addr.deliveryCharge));
              return;
            }

            const cityText = (addr.city || "").toLowerCase();
            const thanaText = (addr.thana || "").toLowerCase();

            // 2. Check sub-urban outer areas first (Force ৳130)
            const isSuburban = DHAKA_SUBURBAN_THANAS.some(
              (t) =>
                cityText.includes(t.toLowerCase()) ||
                thanaText.includes(t.toLowerCase()),
            );

            if (isSuburban) {
              setShippingCharge(130);
              return;
            }

            // 3. Otherwise check inside Dhaka core / Savar (৳80)
            const isInsideDhaka =
              cityText.includes("dhaka") ||
              INSIDE_DHAKA_THANAS.some(
                (t) =>
                  thanaText === t.toLowerCase() ||
                  cityText.includes(t.toLowerCase()),
              );

            setShippingCharge(isInsideDhaka ? 80 : 130);
          }
        }
      }

      if (session?.user?.email) {
        if (session.user.name) {
          setCustomerName(session.user.name);
        }

        const response = await getUserAddress();
        if (
          response?.success &&
          response.addresses &&
          response.addresses.length > 0
        ) {
          const fetchedAddresses = response.addresses;
          setAddresses(fetchedAddresses);

          const defaultAddr =
            fetchedAddresses.find((a) => a.isDefault) || fetchedAddresses[0];
          setSelectedAddressId(defaultAddr._id);

          const initialPhone = defaultAddr.phone || "";
          setPhone(initialPhone);
          setQrSenderPhone(initialPhone);

          calculateShippingForAddress(defaultAddr);
        }
      }
      setIsInitializing(false);
    }

    initCheckout(); // 🟢 Ensured proper syntax here
  }, [cart, router, status, session, showSuccessModal]);

  // Helper to compute shipping charge based on selected address
  function calculateShippingForAddress(addr) {
    if (!addr) return;

    // 1. If saved address already has a deliveryCharge, use it!
    if (addr.deliveryCharge) {
      setShippingCharge(Number(addr.deliveryCharge));
      return;
    }

    const cityText = (addr.city || "").toLowerCase();
    const thanaText = (addr.thana || "").toLowerCase();

    // 2. Check sub-urban outer areas first (Force ৳130)
    const isSuburban = DHAKA_SUBURBAN_THANAS.some(
      (t) =>
        cityText.includes(t.toLowerCase()) ||
        thanaText.includes(t.toLowerCase()),
    );

    if (isSuburban) {
      setShippingCharge(130);
      return;
    }

    // 3. Otherwise check inside Dhaka core / Savar (৳80)
    const isInsideDhaka =
      cityText.includes("dhaka") ||
      INSIDE_DHAKA_THANAS.some(
        (t) =>
          thanaText === t.toLowerCase() || cityText.includes(t.toLowerCase()),
      );

    setShippingCharge(isInsideDhaka ? 80 : 130);
  }

  // Handle selecting a specific address card during checkout
  const handleSelectAddress = (addr) => {
    setSelectedAddressId(addr._id);
    if (addr.phone) {
      setPhone(addr.phone);
      setQrSenderPhone(addr.phone);
    }
    calculateShippingForAddress(addr);
  };

  // Handle setting primary default address from checkout
  const handleSetPrimary = async (e, id) => {
    e.stopPropagation();
    setSettingDefaultId(id);
    const result = await setDefaultAddress(id);
    if (result.success) {
      toast.success("Primary address updated!");
      // Update local addresses state flags
      setAddresses((prev) =>
        prev.map((a) => ({ ...a, isDefault: a._id === id })),
      );
    } else {
      toast.error("Failed to update primary address.");
    }
    setSettingDefaultId(null);
  };

  const handleCopyBkash = async () => {
    try {
      await navigator.clipboard.writeText("01725101880");
      setCopiedBkash(true);
      toast.success("bKash number copied!");
      setTimeout(() => setCopiedBkash(false), 2000);
    } catch {
      toast.error("Could not copy number");
    }
  };

  // Active User Address Object for Order Payload
  const activeAddress = useMemo(() => {
    return (
      addresses.find((a) => a._id === selectedAddressId) || addresses[0] || null
    );
  }, [addresses, selectedAddressId]);

  // Dynamic Calculations
  const { subtotal, totalSavings } = useMemo(() => {
    return checkoutItems.reduce(
      (acc, item) => {
        const itemPrice = Math.max(0, Number(item.price) || 0);
        const basePrice = Math.max(0, Number(item.basePrice) || itemPrice);
        const qty = Math.max(1, Number(item.quantity) || 1);

        acc.subtotal += itemPrice * qty;
        acc.totalSavings += Math.max(0, basePrice - itemPrice) * qty;
        return acc;
      },
      { subtotal: 0, totalSavings: 0 },
    );
  }, [checkoutItems]);

  const finalTotal = subtotal + shippingCharge;
  const baseForFee = paymentMethod === "COD" ? shippingCharge : finalTotal;
  const mobileBankingFee = baseForFee * 0.015;
  const payableNow = baseForFee + mobileBankingFee;
  const dueOnDelivery = paymentMethod === "COD" ? subtotal : 0;

  // Image Upload Handler
  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (!file.type.startsWith("image/")) {
        toast.error("Please upload a valid image file");
        return;
      }
      setPaymentScreenshot(file);
      const url = URL.createObjectURL(file);
      setPreviewUrl(url);
    }
  };

  const removeScreenshot = () => {
    setPaymentScreenshot(null);
    setPreviewUrl("");
  };

  // Convert File to Base64 String helper
  const convertFileToBase64 = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result);
      reader.onerror = (error) => reject(error);
    });
  };

  const handlePlaceOrder = async () => {
    if (status === "unauthenticated") {
      toast.error("Please login to place an order");
      router.push("/login?callbackUrl=/dashboard/checkout");
      return;
    }

    if (!customerName.trim()) {
      toast.error("Customer Name is required");
      return;
    }

    if (!activeAddress) {
      toast.error("Please select a shipping address");
      return;
    }

    if (!phone || !isValidBDPhone(phone)) {
      toast.error(
        "Valid BD phone number is required (e.g. 01725-101880, 01725101880, or +8801725101880)",
      );
      return;
    }

    // Check sender account/phone number
    if (!qrSenderPhone || !isValidBDPhone(qrSenderPhone)) {
      toast.error(
        "Valid sender account/phone number is required (e.g. 01725-101880 or 01725101880)",
      );
      return;
    }
    if (!qrTxnId.trim()) {
      toast.error("Transaction ID (TxnID) is required");
      return;
    }

    if (!paymentScreenshot) {
      toast.error("Payment screenshot is required");
      return;
    }

    setLoading(true);

    try {
      const screenshotBase64 = await convertFileToBase64(paymentScreenshot);
      const userEmail = session?.user?.email || activeAddress?.email || "";
      const cleanedDeliveryPhone = sanitizeBDPhone(phone);
      const cleanedSenderPhone = sanitizeBDPhone(qrSenderPhone);

      const orderData = {
        userId: session?.user?.id,
        email: userEmail,
        customerName: customerName.trim(),
        items: checkoutItems.map((item) => {
          const resolvedVariantId =
            item.variantId ||
            item.variant?._id ||
            item.variant?.variantId ||
            null;

          const variantName =
            typeof item.variant === "string"
              ? item.variant
              : item.variant?.name ||
                item.variantName ||
                item.color ||
                "Default";

          const resolvedSku = item.sku || item.variant?.sku || "";
          const resolvedSize = item.size || item.variant?.size || "N/A";
          const resolvedColor = item.color || item.variant?.color || "";
          const itemImg =
            item.image ||
            item.imageUrl ||
            item.thumbnail ||
            item.variant?.image ||
            "/placeholder.png";

          return {
            productId: item.productId || item._id,
            name: item.name || item.productName,
            price: Number(item.price),
            quantity: Number(item.quantity),
            image: itemImg,
            variantId: resolvedVariantId,
            sku: resolvedSku,
            color: resolvedColor,
            size: resolvedSize,
            variant: {
              _id: resolvedVariantId,
              variantId: resolvedVariantId,
              name: variantName,
              color: resolvedColor,
              size: resolvedSize,
              sku: resolvedSku,
              image: itemImg,
            },
            note: item.note || "",
          };
        }),
        totalAmount: Number((finalTotal + mobileBankingFee).toFixed(2)),
        paidAmount: Number(payableNow.toFixed(2)),
        dueAmount: Number(dueOnDelivery.toFixed(2)),
        deliveryCharge: Number(shippingCharge),
        paymentMethod:
          paymentMethod === "COD"
            ? "Partial_COD_BanglaQR"
            : "Full_PrePay_BanglaQR",
        mobileBankingFee: Number(mobileBankingFee.toFixed(2)),
        phone: cleanedDeliveryPhone,
        paymentDetails: {
          sourcePhone: cleanedSenderPhone,
          transactionId: qrTxnId.trim(),
          screenshot: screenshotBase64,
          gatewayStatus: "MANUAL_VERIFICATION",
        },
        paymentStatus: "Verifying",
        shippingAddress: {
          ...activeAddress,
          phone: cleanedDeliveryPhone,
          email: userEmail,
        },
      };

      const response = await createOrder(orderData);

      if (response?.success) {
        setPlacedOrderDetails(response.order || orderData);

        localStorage.removeItem("checkoutItems");

        if (typeof deleteSelectedItems === "function") {
          const boughtIds = checkoutItems.map((i) => i._id || i.productId);
          deleteSelectedItems(boughtIds);
        }

        setShowSuccessModal(true);
        toast.success("Order placed successfully!");
      } else {
        toast.error(response?.message || "Failed to create order.");
      }
    } catch (error) {
      console.error("CHECKOUT_ERROR:", error);
      toast.error("Failed to initiate order. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (isInitializing || status === "loading")
    return (
      <div className="flex items-center justify-center min-h-screen bg-white">
        <Loader2 className="animate-spin text-[#EA638C]" size={40} />
      </div>
    );

  return (
    <div className="relative grid max-w-6xl grid-cols-1 gap-12 px-4 py-10 pt-6 mx-auto lg:grid-cols-3 bg-[#FAFAFA]">
      <div className="space-y-10 lg:col-span-2">
        {/* SECTION 01: DESTINATION & ADDRESS SELECTOR */}
        <section className="space-y-6">
          <h2 className="flex items-center gap-3 text-2xl font-bold font-serif text-[#3E442B] uppercase italic">
            <MapPin className="text-[#EA638C]" size={28} /> Destination
          </h2>

          <div className="space-y-4">
            {/* Customer Name */}
            <div className="relative group">
              <div className="absolute left-6 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-[#EA638C]">
                <User size={20} />
              </div>
              <input
                type="text"
                placeholder="Customer Name *"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full pl-16 p-6 rounded-[2rem] border-2 border-gray-100 focus:border-[#EA638C] bg-white outline-none font-bold text-[#3E442B]"
              />
            </div>

            {/* Delivery Phone */}
            <div className="relative group">
              <div className="absolute left-6 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-[#EA638C]">
                <Phone size={20} />
              </div>
              <input
                type="tel"
                placeholder="Confirm Delivery Phone *"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full pl-16 p-6 rounded-[2rem] border-2 border-gray-100 focus:border-[#EA638C] bg-white outline-none font-bold text-[#3E442B]"
              />
            </div>
          </div>

          {/* Saved Addresses Selector Cards */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-black text-[#EA638C] uppercase tracking-[0.2em]">
                Select Delivery Address
              </p>
              <Link href="/dashboard/address?callbackUrl=/dashboard/checkout&autoAdd=true">
                Add New Address
              </Link>
            </div>

            {addresses.length === 0 ? (
              <div className="p-6 text-center bg-white border border-gray-100 rounded-3xl">
                <p className="text-xs font-bold text-gray-400">
                  No saved addresses found.
                </p>
                <Link
                  href="/dashboard/address?callbackUrl=/dashboard/checkout&autoAdd=true"
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#3E442B] hover:text-[#EA638C] transition-colors"
                >
                  <Plus size={14} /> Add New Address
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {addresses.map((addr) => {
                  const isSelected = selectedAddressId === addr._id;

                  return (
                    <div
                      key={addr._id}
                      onClick={() => handleSelectAddress(addr)}
                      className={`relative p-5 rounded-[2rem] border-2 transition-all cursor-pointer ${
                        isSelected
                          ? "bg-gradient-to-br from-[#FBB6E6]/10 to-white border-[#EA638C] shadow-md"
                          : "bg-white border-gray-100 hover:border-gray-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <div className="mt-1 text-[#EA638C]">
                            {isSelected ? (
                              <CheckCircle2
                                size={20}
                                fill="#EA638C"
                                className="text-white"
                              />
                            ) : (
                              <div className="w-5 h-5 border-2 border-gray-300 rounded-full" />
                            )}
                          </div>

                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-3 py-0.5 bg-[#3E442B] text-white text-[10px] font-black uppercase rounded-lg">
                                {addr.label || "Home"}
                              </span>

                              {addr.isDefault ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-[#EA638C] text-white text-[10px] font-black uppercase rounded-lg">
                                  <Star size={10} fill="currentColor" /> Primary
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={settingDefaultId === addr._id}
                                  onClick={(e) => handleSetPrimary(e, addr._id)}
                                  className="text-[10px] font-bold text-gray-400 hover:text-[#EA638C] transition-colors"
                                >
                                  {settingDefaultId === addr._id
                                    ? "Saving..."
                                    : "Set as primary"}
                                </button>
                              )}
                            </div>

                            <p className="text-base font-bold font-serif text-[#3E442B]">
                              {addr.fullName ||
                                customerName ||
                                session?.user?.name}
                            </p>
                            <p className="text-xs font-medium leading-relaxed text-gray-500">
                              {addr.street}
                            </p>
                            <p className="text-xs font-semibold text-[#EA638C]">
                              {addr.city} {addr.zipCode && `• ${addr.zipCode}`}
                            </p>
                            <p className="text-xs font-medium text-gray-400">
                              {addr.phone}
                            </p>
                          </div>
                        </div>

                        <span className="inline-flex items-center gap-1 text-xs font-black text-[#3E442B] bg-gray-50 px-3 py-1.5 rounded-xl shrink-0">
                          <Truck size={14} className="text-[#EA638C]" /> ৳
                          {addr.deliveryCharge || 80} DC
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* SECTION 02: ITEMS REVIEW */}
        <section className="space-y-6">
          <h2 className="flex items-center gap-3 text-2xl font-bold font-serif text-[#3E442B] uppercase italic">
            <ShoppingBag className="text-[#EA638C]" size={28} /> 02. Purchased
            Items ({checkoutItems.length})
          </h2>
          <div className="space-y-3">
            {checkoutItems.map((item, idx) => {
              const itemImg =
                item.image ||
                item.thumbnail ||
                item.variant?.image ||
                "/placeholder.png";
              const variantTitle =
                typeof item.variant === "string"
                  ? item.variant
                  : item.variant?.name;
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between p-4 bg-white border border-gray-100 shadow-sm rounded-2xl"
                >
                  <div className="flex items-center gap-4">
                    <img
                      src={itemImg}
                      alt={item.name || "Product"}
                      className="object-cover border border-gray-100 w-14 h-14 rounded-xl"
                    />
                    <div>
                      <h4 className="text-sm font-bold text-[#3E442B] truncate max-w-[200px] md:max-w-xs">
                        {item.name || item.productName}
                      </h4>
                      <p className="text-[11px] text-gray-400 font-medium">
                        Qty: {item.quantity}{" "}
                        {variantTitle && `Variant: ${variantTitle}`}{" "}
                        {item.size &&
                          item.size !== "N/A" &&
                          `Size: ${item.size}`}
                      </p>
                    </div>
                  </div>
                  <span className="font-serif font-bold text-sm text-[#3E442B]">
                    ৳
                    {(
                      Number(item.price) * Number(item.quantity)
                    ).toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 03: PAYMENT PLAN */}
        <section className="space-y-6">
          <h2 className="flex items-center gap-3 text-2xl font-bold font-serif text-[#3E442B] uppercase italic">
            <CreditCard className="text-[#EA638C]" size={28} /> 03. Payment Plan
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              {
                id: "COD",
                label: "Partial COD",
                sub: `Pay Shipping Now (৳${shippingCharge}) & Rest on Delivery`,
              },
              {
                id: "Online",
                label: "Full Pre-pay",
                sub: `Pay Entire Invoice Now (৳${finalTotal})`,
              },
            ].map((method) => (
              <button
                key={method.id}
                type="button"
                onClick={() => setPaymentMethod(method.id)}
                className={`p-6 rounded-[2.5rem] border-2 flex flex-col gap-1 items-start text-left transition-all cursor-pointer ${paymentMethod === method.id ? "border-[#EA638C] bg-[#3E442B] text-white shadow-xl scale-[1.02]" : "border-gray-100 text-gray-400 bg-white hover:border-[#EA638C]/50"}`}
              >
                <span
                  className={`text-sm italic font-bold font-serif tracking-widest uppercase ${paymentMethod === method.id ? "text-[#FBB6E6]" : "text-[#3E442B]"}`}
                >
                  {method.label}
                </span>
                <span className="text-[10px] font-black uppercase tracking-wider opacity-60">
                  {method.sub}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* SECTION 04: BANGLA QR VERIFICATION */}
        <section className="relative overflow-hidden bg-white border-2 border-[#3E442B] p-5 sm:p-8 rounded-[2.5rem] shadow-sm transition-all space-y-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100">
            <h2 className="flex items-center gap-2.5 text-lg sm:text-xl font-bold font-serif text-[#3E442B] uppercase italic">
              <QrCode className="text-[#EA638C] shrink-0" size={24} />
              <span>Islami Bank Bangla QR</span>
            </h2>
            <span className="shrink-0 text-[10px] font-black uppercase tracking-widest text-[#EA638C] bg-[#FBB6E6]/30 px-3 py-1 rounded-full border border-[#EA638C]/20">
              Instant Pay
            </span>
          </div>

          <div className="grid items-start grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Clickable QR Code Display Area + bKash Fallback */}
            <div className="space-y-4 lg:col-span-6">
              <div
                onClick={() => setShowQrModal(true)}
                className="bg-gradient-to-b from-[#FBB6E6]/20 via-white to-[#FBB6E6]/10 p-6 sm:p-8 rounded-[2.5rem] border-2 border-[#EA638C]/30 text-center flex flex-col items-center justify-center shadow-md cursor-pointer group hover:border-[#EA638C] transition-all"
              >
                <div className="relative p-4 sm:p-5 bg-white shadow-xl rounded-3xl border border-gray-200 mb-4 w-full max-w-[320px] sm:max-w-[360px] aspect-square flex items-center justify-center overflow-hidden">
                  <img
                    src="/charmsqrcode.jpg"
                    alt="Islami Bank Bangla QR"
                    className="object-contain w-full h-full transition-transform duration-300 rounded-2xl group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-[#3E442B]/40 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white font-bold text-xs uppercase tracking-wider">
                    <Maximize2 size={18} /> Click to Enlarge
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs font-black text-[#3E442B] uppercase tracking-wider bg-white px-4 py-2 rounded-full border border-gray-200 shadow-sm group-hover:border-[#EA638C] transition-colors">
                  <Scan size={15} className="text-[#EA638C]" />
                  <span>Scan to Pay • ৳{payableNow.toFixed(2)}</span>
                </div>
                <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-bold text-gray-500">
                  <Sparkles size={13} className="text-[#EA638C]" />
                  <span>bKash • Nagad • CellFin • Any Banking App</span>
                </div>
              </div>

              {/* bKash Fallback Section */}
              <div className="p-4 bg-[#FAFAFA] border-2 border-[#EA638C]/25 rounded-[2rem] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#EA638C]">
                    <Smartphone size={13} /> bKash Send Money
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyBkash}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold text-white bg-[#3E442B] hover:bg-[#EA638C] rounded-lg transition-colors cursor-pointer"
                  >
                    {copiedBkash && <Check size={12} />}
                    <span>{copiedBkash ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <p className="text-xs text-gray-600">
                  if you are unable to pay through the scanner just pay to bkash
                  and do send money
                </p>
                <p className="font-mono text-sm font-bold text-[#3E442B]">
                  01725101880
                </p>
              </div>
            </div>

            {/* Form & Instructions Column */}
            <div className="space-y-5 lg:col-span-6">
              <div className="bg-[#FAFAFA] p-4 rounded-2xl border border-gray-100 text-xs text-gray-600 space-y-1">
                <p className="font-medium leading-relaxed">
                  Scan the QR code to complete your payment of{" "}
                  <strong className="text-[#EA638C] font-bold text-sm">
                    ৳{payableNow.toFixed(2)}
                  </strong>
                  <span className="text-[10px] text-gray-400 font-normal">
                    {" "}
                    (+1.5% gateway charge)
                  </span>
                  .
                </p>
                {paymentMethod === "COD" && (
                  <p className="text-[11px] font-bold text-[#3E442B]/80 pt-1 border-t border-gray-200/60">
                    - Remaining ৳{dueOnDelivery.toLocaleString()} payable as
                    Cash on Delivery.
                  </p>
                )}
              </div>

              <div className="space-y-4">
                {/* Sender Account */}
                <div>
                  <label className="flex items-center gap-1.5 text-[10px] font-black text-[#3E442B] uppercase tracking-wider mb-1.5">
                    <Smartphone size={13} className="text-[#EA638C]" />
                    <span>
                      Sender Phone / Account Number{" "}
                      <span className="text-red-500">*</span>
                    </span>
                  </label>
                  <input
                    type="tel"
                    placeholder="e.g. 01XXXXXXXXX"
                    value={qrSenderPhone}
                    onChange={(e) => setQrSenderPhone(e.target.value)}
                    className="w-full p-3.5 sm:p-4 rounded-xl border border-gray-200 bg-gray-50/30 focus:bg-white outline-none focus:border-[#EA638C] focus:ring-2 focus:ring-[#EA638C]/10 font-semibold text-sm text-[#3E442B] transition-all"
                  />
                </div>

                {/* Transaction ID */}
                <div>
                  <label className="flex items-center gap-1.5 text-[10px] font-black text-[#3E442B] uppercase tracking-wider mb-1.5">
                    <Hash size={13} className="text-[#EA638C]" />
                    <span>
                      Transaction ID (TxnID){" "}
                      <span className="text-red-500">*</span>
                    </span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 8N76D3W2A"
                    value={qrTxnId}
                    onChange={(e) => setQrTxnId(e.target.value)}
                    className="w-full p-3.5 sm:p-4 rounded-xl border border-gray-200 bg-gray-50/30 focus:bg-white outline-none focus:border-[#EA638C] focus:ring-2 focus:ring-[#EA638C]/10 font-semibold text-sm text-[#3E442B] transition-all uppercase tracking-wider"
                  />
                </div>

                {/* Payment Screenshot Upload */}
                <div>
                  <label className="flex items-center gap-1.5 text-[10px] font-black text-[#3E442B] uppercase tracking-wider mb-1.5">
                    <ImageIcon size={13} className="text-[#EA638C]" />
                    <span>
                      Transaction Screenshot{" "}
                      <span className="text-red-500">*</span>
                    </span>
                  </label>
                  {!previewUrl ? (
                    <label className="group flex flex-col items-center justify-center w-full p-4 border-2 border-dashed border-gray-200 hover:border-[#EA638C] rounded-2xl cursor-pointer bg-gray-50/50 hover:bg-[#FBB6E6]/10 transition-all text-center">
                      <div className="p-2.5 rounded-full bg-white shadow-xs text-gray-400 group-hover:text-[#EA638C] group-hover:scale-110 transition-all mb-1.5">
                        <Upload size={18} />
                      </div>
                      <span className="text-xs font-bold text-[#3E442B] tracking-wide">
                        Click or drag image to upload
                      </span>
                      <span className="text-[10px] font-medium text-gray-400 mt-0.5">
                        PNG, JPG or WEBP (Max 5MB)
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageChange}
                        className="hidden"
                      />
                    </label>
                  ) : (
                    <div className="relative flex items-center gap-3 p-3 bg-white border border-[#EA638C]/30 rounded-2xl shadow-xs">
                      <img
                        src={previewUrl}
                        alt="Payment Screenshot Preview"
                        className="object-cover w-12 h-12 border border-gray-200 sm:w-14 sm:h-14 rounded-xl shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-[#3E442B] truncate">
                          {paymentScreenshot?.name || "Screenshot uploaded"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={removeScreenshot}
                        className="p-2 text-gray-400 hover:text-red-500 transition-colors cursor-pointer"
                        aria-label="Remove screenshot"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ORDER SUMMARY & CHECKOUT BUTTON */}
      <aside className="space-y-6 lg:col-span-1">
        <div className="sticky top-6 p-6 sm:p-8 bg-white border-2 border-gray-100 rounded-[2.5rem] shadow-sm space-y-6">
          <h3 className="text-xl font-bold font-serif text-[#3E442B] uppercase italic">
            Order Summary
          </h3>

          <div className="space-y-3 text-sm">
            <div className="flex justify-between text-gray-500">
              <span>Subtotal</span>
              <span className="font-bold text-[#3E442B]">
                ৳{subtotal.toLocaleString()}
              </span>
            </div>
            {totalSavings > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span className="inline-flex items-center gap-1">
                  <BadgePercent size={15} /> Savings
                </span>
                <span className="font-bold">
                  -৳{totalSavings.toLocaleString()}
                </span>
              </div>
            )}
            <div className="flex justify-between text-gray-500">
              <span>Delivery Charge</span>
              <span className="font-bold text-[#3E442B]">
                ৳{shippingCharge.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between text-gray-500">
              <span>Gateway Fee (1.5%)</span>
              <span className="font-bold text-[#3E442B]">
                ৳{mobileBankingFee.toFixed(2)}
              </span>
            </div>

            <div className="pt-3 border-t border-gray-100 flex justify-between text-base font-bold text-[#3E442B]">
              <span>Payable Now</span>
              <span className="text-[#EA638C]">৳{payableNow.toFixed(2)}</span>
            </div>

            {paymentMethod === "COD" && (
              <div className="flex justify-between text-xs text-gray-500">
                <span>Due on Delivery</span>
                <span className="font-bold text-[#3E442B]">
                  ৳{dueOnDelivery.toLocaleString()}
                </span>
              </div>
            )}
          </div>

<div className="relative group">
  <div
    aria-hidden="true"
    className="
      pointer-events-none absolute inset-x-2 -bottom-1 h-4 rounded-full
      bg-gradient-to-r from-[#EA638C] via-[#FBB6E6] to-[#3E442B]
      opacity-20 blur-md transition-opacity duration-300
      group-hover:opacity-55
    "
  />
  <button
    type="button"
    disabled={loading}
    onClick={handlePlaceOrder}
    className="
      relative w-full overflow-hidden rounded-2xl px-4 py-3.5
      bg-gradient-to-r from-[#3E442B] via-[#4c5436] to-[#3E442B]
      text-white font-semibold tracking-wide
      border border-[#FBB6E6]/30
      shadow-[0_8px_20px_-6px_rgba(62,68,43,0.45)]
      transition-all duration-300 ease-out
      hover:-translate-y-0.5 hover:border-[#FBB6E6]/70
      hover:shadow-[0_12px_24px_-6px_rgba(234,99,140,0.4)]
      active:translate-y-0 active:scale-[0.99]
      disabled:opacity-60 disabled:pointer-events-none
      cursor-pointer
    "
  >
    <span
      aria-hidden="true"
      className="
        z-0 pointer-events-none absolute inset-y-0 -left-full w-1/2
        -skew-x-12 bg-gradient-to-r from-transparent via-[#FBB6E6]/25 to-transparent
        transition-all duration-700 ease-out
        group-hover:left-[140%]
      "
    />
    {loading ? (
      <span className="relative z-10 flex items-center justify-center gap-2 text-[11px] uppercase tracking-wider whitespace-nowrap">
        <Loader2 className="animate-spin text-[#FBB6E6] shrink-0" size={16} />
        <span>Placing Order...</span>
      </span>
    ) : (
      <span className="relative z-10 flex items-center justify-center gap-2">
        <Sparkles
          size={14}
          className="text-[#FBB6E6] shrink-0 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110"
        />

        {/* Amount: visible normally, hidden on hover */}
        <span
          className="
            max-w-[140px] opacity-100
            rounded-lg bg-[#EA638C] px-2.5 py-0.5 text-[11px] sm:text-xs font-extrabold text-white whitespace-nowrap
            transition-all duration-300 ease-out
            group-hover:max-w-0 group-hover:px-0 group-hover:opacity-0 group-hover:overflow-hidden
          "
        >
          ৳{payableNow.toFixed(2)}
        </span>

        {/* Confirm Order: hidden normally, appears on hover */}
        <span
          className="
            max-w-0 opacity-0 overflow-hidden
            text-[10px] sm:text-[11px] uppercase tracking-wider font-bold text-white whitespace-nowrap
            transition-all duration-300 ease-out
            group-hover:max-w-[200px] group-hover:opacity-100
          "
        >
          Confirm Order
        </span>

        <ArrowRight
          size={15}
          className="text-[#FBB6E6] shrink-0 transition-transform duration-300 group-hover:translate-x-1"
        />
      </span>
    )}
  </button>
</div>

          <div className="flex items-center justify-center gap-2 text-[11px] text-gray-400">
            <ShieldCheck size={15} className="text-[#EA638C]" />
            <span>Manual QR &amp; bKash Verification</span>
          </div>
        </div>
      </aside>

      {/* QR ENLARGE MODAL */}
      {showQrModal && (
        <div
          onClick={() => setShowQrModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md p-6 bg-white rounded-[2rem] shadow-2xl space-y-4 text-center"
          >
            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="absolute top-4 right-4 p-2 text-gray-500 hover:text-[#3E442B] cursor-pointer"
              aria-label="Close QR modal"
            >
              <X size={20} />
            </button>
            <h3 className="text-lg font-bold font-serif text-[#3E442B] uppercase">
              Islami Bank Bangla QR
            </h3>
            <img
              src="/charmsqrcode.jpg"
              alt="Enlarged Bangla QR"
              className="object-contain w-full max-h-[360px] mx-auto rounded-2xl"
            />
            <p className="text-xs text-gray-600">
              if you are unable to pay through the scanner just pay to bkash and
              do send money:{" "}
              <strong className="font-mono text-[#3E442B]">01725101880</strong>
            </p>
          </div>
        </div>
      )}

      {/* ORDER SUCCESS MODAL */}
      {/* SUCCESS MODAL */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
          <div className="bg-white max-w-md w-full rounded-[2.5rem] p-8 text-center space-y-6 shadow-2xl border-4 border-[#EA638C] animate-in fade-in zoom-in duration-200">
            <div className="w-20 h-20 mx-auto bg-[#FBB6E6]/30 text-[#EA638C] rounded-full flex items-center justify-center">
              <CheckCircle2 size={42} />
            </div>
            <div className="space-y-2">
              <h3 className="text-2xl font-serif font-bold text-[#3E442B] italic uppercase">
                Order Confirmed!
              </h3>
              <p className="text-xs leading-relaxed text-gray-500">
                Thank you for your purchase. Your payment is marked as{" "}
                <strong className="text-[#3E442B]">Verifying</strong> and will
                be confirmed once your QR or bKash Send Money transaction is
                checked.
              </p>
<p className="px-4 py-3 text-xs leading-relaxed font-semibold text-[#EA638C] bg-[#FBB6E6]/20 border border-[#EA638C]/35 rounded-2xl">
  Please take an &ldquo;unpacking video&rdquo; to claim any refund; without a
  proper unpacking video, no complaint will be granted.
</p>

            </div>

            {/* Estimated Delivery Time Range Badge */}
            {(() => {
              const cityText = (activeAddress?.city || "").toLowerCase();
              const thanaText = (activeAddress?.thana || "").toLowerCase();

      {/* SUCCESS MODAL */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
          <div className="bg-white max-w-md w-full rounded-[2.5rem] p-8 text-center space-y-6 shadow-2xl border-4 border-[#EA638C] animate-in fade-in zoom-in duration-200">
            <div className="w-20 h-20 mx-auto bg-[#FBB6E6]/30 text-[#EA638C] rounded-full flex items-center justify-center">
              <CheckCircle2 size={42} />
            </div>
            <div className="space-y-2">
              <h3 className="text-2xl font-serif font-bold text-[#3E442B] italic uppercase">
                Order Confirmed!
              </h3>
              <p className="text-xs leading-relaxed text-gray-500">
                Thank you for your purchase. Your payment verification is in
                progress and your order is being packed.
              </p>
            </div>

            {/* Estimated Delivery Time Range Badge */}
            {(() => {
              const cityText = (activeAddress?.city || "").toLowerCase();
              const thanaText = (activeAddress?.thana || "").toLowerCase();

              const isSuburban = DHAKA_SUBURBAN_THANAS?.some(
                (t) =>
                  cityText.includes(t.toLowerCase()) ||
                  thanaText.includes(t.toLowerCase()),
              );

              const isInsideDhakaOrSavar =
                !isSuburban &&
                (cityText.includes("dhaka") ||
                  cityText.includes("savar") ||
                  thanaText.includes("savar") ||
                  INSIDE_DHAKA_THANAS?.some(
                    (t) =>
                      thanaText === t.toLowerCase() ||
                      cityText.includes(t.toLowerCase()),
                  ));

              // Inside Dhaka/Savar: 3 to 5 days | Outer Districts & Suburban: 4 to 6 days
              const minDays = isInsideDhakaOrSavar ? 3 : 4;
              const maxDays = isInsideDhakaOrSavar ? 5 : 6;

              const startDate = new Date();
              startDate.setDate(startDate.getDate() + minDays);

              const endDate = new Date();
              endDate.setDate(endDate.getDate() + maxDays);

              const formattedStart = startDate.toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              });
              const formattedEnd = endDate.toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              });

              return (
                <div className="p-4 rounded-2xl bg-[#FBB6E6]/20 border border-[#FBB6E6] text-[#3E442B] text-xs flex flex-col items-center justify-center gap-1">
                  <span className="font-bold uppercase tracking-wider text-[10px] text-[#EA638C]">
                    Estimated Delivery
                  </span>
                  <span className="font-semibold">
                    Expected between <strong>{formattedStart}</strong> and{" "}
                    <strong>{formattedEnd}</strong> ({minDays}–{maxDays} days)
                  </span>
                </div>
              );
            })()}

            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowSuccessModal(false);
                  router.push("/dashboard/orders");
                }}
                className="w-full py-4 bg-[#3E442B] hover:bg-[#EA638C] text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>View My Orders</span> <ArrowRight size={16} />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowSuccessModal(false);
                  if (typeof clearCart === "function") clearCart();
                  router.push("/");
                }}
                className="w-full py-3 rounded-2xl border border-gray-200 text-xs font-bold uppercase tracking-wider text-[#3E442B] hover:border-[#EA638C] transition-colors cursor-pointer"
              >
                Continue Shopping
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
