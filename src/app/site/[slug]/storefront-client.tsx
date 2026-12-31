"use client";

import { useMemo, useState } from "react";
import { Check, MessageCircle, ShoppingBag, Tag, X } from "lucide-react";

export interface StorefrontVariant {
  label: string;
  price: number | null;
}

export interface StorefrontProduct {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  currency: string | null;
  image_url: string | null;
  category?: string | null;
  variants?: StorefrontVariant[] | null;
}

interface StorefrontClientProps {
  brandName: string;
  slug: string;
  category: "online_business" | "services" | "product_shop";
  language: "en" | "bn";
  products: StorefrontProduct[];
  whatsappBaseUrl: string | null;
  buttonClass: string;
  badgeClass: string;
  initialProductId?: string | null;
}

export function StorefrontClient({
  brandName,
  slug,
  category,
  language,
  products,
  whatsappBaseUrl,
  buttonClass,
  badgeClass,
  initialProductId,
}: StorefrontClientProps) {
  const isBn = language === "bn";
  const allLabel = isBn ? "সবগুলো" : "All";
  const [selectedCategory, setSelectedCategory] = useState<string>(allLabel);
  const [selectedVariants, setSelectedVariants] = useState<Record<string, number>>({});
  const [activeProduct, setActiveProduct] = useState<StorefrontProduct | null>(() => {
    if (!initialProductId) return null;
    return products.find((p) => p.id === initialProductId) ?? null;
  });

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return set.size > 0 ? [allLabel, ...Array.from(set)] : [];
  }, [products, allLabel]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === allLabel) return products;
    return products.filter(
      (p) => (p.category?.trim() || "") === selectedCategory
    );
  }, [products, selectedCategory, allLabel]);

  const buildBuyNowUrl = (product: StorefrontProduct) => {
    if (!whatsappBaseUrl) return null;
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const variantIdx = selectedVariants[product.id] ?? 0;
    const chosenVariant = variants[variantIdx] ?? null;
    const activePrice =
      chosenVariant?.price !== null && chosenVariant?.price !== undefined
        ? chosenVariant.price
        : product.price;
    const currency = product.currency || "BDT";
    const priceText =
      activePrice !== null && activePrice !== undefined
        ? `${currency} ${Number(activePrice).toLocaleString()}`
        : isBn
          ? "ইনবক্সে জানুন"
          : "Price on inquiry";
    const productUrl = `https://sms.unfairsujon.shop/site/${slug}?product=${product.id}`;

    const lines = isBn
      ? [
          `আসসালামু আলাইকুম! আমি ${brandName} থেকে এই প্রোডাক্টটি কিনতে আগ্রহী:`,
          `প্রোডাক্ট: ${product.name}`,
          ...(chosenVariant ? [`অপশন/সাইজ: ${chosenVariant.label}`] : []),
          `দাম: ${priceText}`,
          `লিংক: ${productUrl}`,
        ]
      : [
          `Hello! I would like to buy this product from ${brandName}:`,
          `Product: ${product.name}`,
          ...(chosenVariant ? [`Option/Size: ${chosenVariant.label}`] : []),
          `Price: ${priceText}`,
          `Link: ${productUrl}`,
        ];
    return `${whatsappBaseUrl}?text=${encodeURIComponent(lines.join("\n"))}`;
  };

  const getDisplayPrice = (product: StorefrontProduct) => {
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const variantIdx = selectedVariants[product.id] ?? 0;
    const chosen = variants[variantIdx];
    const price =
      chosen?.price !== null && chosen?.price !== undefined
        ? chosen.price
        : product.price;
    const currency = product.currency || "BDT";
    if (price !== null && price !== undefined) {
      return `${currency} ${Number(price).toLocaleString()}`;
    }
    return isBn ? "দাম জানতে ক্লিক করুন" : "Contact for price";
  };

  return (
    <>
      <section className="uc-page-enter space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-white">
              {category === "services"
                ? isBn
                  ? "সার্ভিস ও প্যাকেজসমূহ"
                  : "Available Services & Packages"
                : isBn
                  ? "প্রোডাক্ট ও অফারসমূহ"
                  : "Products & Offers"}
            </h2>
            <p className="text-xs text-slate-400">
              {isBn
                ? "পছন্দের সাইজ, কালার বা প্যাকেজ সিলেক্ট করে Buy Now বাটনে ক্লিক করে সরাসরি WhatsApp-এ অর্ডার করুন।"
                : "Select a size, color, or package option and click Buy Now to order directly on WhatsApp."}
            </p>
          </div>
          {categories.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    selectedCategory === cat
                      ? badgeClass
                      : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProducts.map((product) => {
            const variants = Array.isArray(product.variants)
              ? product.variants
              : [];
            const selectedIdx = selectedVariants[product.id] ?? 0;
            const buyNowUrl = buildBuyNowUrl(product);

            return (
              <div
                key={product.id}
                className="uc-card-interactive flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/75 shadow-md"
              >
                <div>
                  {product.image_url ? (
                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="block w-full overflow-hidden border-b border-slate-800"
                    >
                      <img
                        src={product.image_url}
                        alt={product.name}
                        className="h-48 w-full object-cover transition duration-300 hover:scale-105"
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="flex h-36 w-full items-center justify-center border-b border-slate-800 bg-slate-950/60 text-slate-600"
                    >
                      <ShoppingBag className="size-10 opacity-40" />
                    </button>
                  )}

                  <div className="space-y-2.5 p-5 pb-3">
                    {product.category?.trim() && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${badgeClass}`}
                      >
                        <Tag className="size-2.5" />
                        {product.category}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="block text-left"
                    >
                      <h3 className="text-base font-semibold text-white hover:underline">
                        {product.name}
                      </h3>
                    </button>
                    {product.description && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-slate-400">
                        {product.description}
                      </p>
                    )}

                    {variants.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {variants.map((v, idx) => {
                          const active = selectedIdx === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                setSelectedVariants((prev) => ({
                                  ...prev,
                                  [product.id]: idx,
                                }))
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                                active
                                  ? badgeClass
                                  : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700"
                              }`}
                            >
                              {active && <Check className="size-3" />}
                              {v.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-5 py-4">
                  <span className="text-base font-bold text-white">
                    {getDisplayPrice(product)}
                  </span>
                  {buyNowUrl ? (
                    <a
                      href={buyNowUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition ${buttonClass}`}
                    >
                      <MessageCircle className="size-3.5" />
                      {isBn ? "কিনুন (Buy Now)" : "Buy Now"}
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300"
                    >
                      {isBn ? "বিস্তারিত" : "Details"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {activeProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setActiveProduct(null)}
        >
          <div
            className="uc-page-enter relative w-full max-w-lg overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveProduct(null)}
              className="absolute right-4 top-4 z-10 flex size-8 items-center justify-center rounded-full bg-black/60 text-slate-200 hover:bg-black"
            >
              <X className="size-4" />
            </button>

            {activeProduct.image_url && (
              <img
                src={activeProduct.image_url}
                alt={activeProduct.name}
                className="h-64 w-full border-b border-slate-800 object-cover"
              />
            )}

            <div className="space-y-4 p-6">
              <div>
                {activeProduct.category?.trim() && (
                  <span
                    className={`mb-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeClass}`}
                  >
                    {activeProduct.category}
                  </span>
                )}
                <h3 className="text-xl font-bold text-white">
                  {activeProduct.name}
                </h3>
                <p className="mt-1 text-lg font-bold text-emerald-400">
                  {getDisplayPrice(activeProduct)}
                </p>
              </div>

              {activeProduct.description && (
                <p className="whitespace-pre-line text-sm leading-relaxed text-slate-300">
                  {activeProduct.description}
                </p>
              )}

              {Array.isArray(activeProduct.variants) &&
                activeProduct.variants.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-400">
                      {isBn ? "সাইজ / অপশন সিলেক্ট করুন:" : "Select Size / Option:"}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {activeProduct.variants.map((v, idx) => {
                        const active =
                          (selectedVariants[activeProduct.id] ?? 0) === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              setSelectedVariants((prev) => ({
                                ...prev,
                                [activeProduct.id]: idx,
                              }))
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                              active
                                ? badgeClass
                                : "border-slate-800 bg-slate-950 text-slate-300"
                            }`}
                          >
                            {active && <Check className="size-3.5" />}
                            {v.label}
                            {v.price !== null
                              ? ` — ${activeProduct.currency || "BDT"} ${Number(v.price).toLocaleString()}`
                              : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {buildBuyNowUrl(activeProduct) && (
                <a
                  href={buildBuyNowUrl(activeProduct)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold shadow-lg transition ${buttonClass}`}
                >
                  <MessageCircle className="size-4" />
                  {isBn ? "WhatsApp-এ অর্ডার করুন" : "Buy Now on WhatsApp"}
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
