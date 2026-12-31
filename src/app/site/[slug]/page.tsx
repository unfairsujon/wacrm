import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { computeBillingStatus } from "@/lib/billing/status";
import { StorefrontClient, type StorefrontProduct } from "./storefront-client";
import {
  Briefcase,
  CheckCircle2,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  ShoppingBag,
  Sparkles,
  Store,
} from "lucide-react";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ product?: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { product: productId } = await searchParams;
  const admin = supabaseAdmin();

  const { data: website } = await admin
    .from("account_websites")
    .select("account_id, brand_name, tagline, banner_url, logo_url")
    .eq("slug", slug.toLowerCase())
    .maybeSingle();

  if (!website) {
    return { title: "Website Not Found" };
  }

  if (productId) {
    const { data: product } = await admin
      .from("products")
      .select("name, description, price, currency, image_url")
      .eq("id", productId)
      .eq("account_id", website.account_id)
      .maybeSingle();

    if (product) {
      const priceLabel =
        product.price != null
          ? ` — ${product.currency || "BDT"} ${Number(product.price).toLocaleString()}`
          : "";
      const title = `${product.name}${priceLabel} | ${website.brand_name}`;
      const description =
        product.description?.trim() ||
        website.tagline?.trim() ||
        `Order ${product.name} from ${website.brand_name} on WhatsApp.`;
      const imageUrl =
        product.image_url?.trim() ||
        website.banner_url?.trim() ||
        website.logo_url?.trim() ||
        undefined;

      return {
        title,
        description,
        openGraph: {
          title,
          description,
          type: "website",
          url: `https://sms.unfairsujon.shop/site/${slug}?product=${productId}`,
          ...(imageUrl ? { images: [{ url: imageUrl }] } : {}),
        },
        twitter: {
          card: imageUrl ? "summary_large_image" : "summary",
          title,
          description,
          ...(imageUrl ? { images: [imageUrl] } : {}),
        },
      };
    }
  }

  const brandImage =
    website.banner_url?.trim() || website.logo_url?.trim() || undefined;
  const title = website.brand_name;
  const description =
    website.tagline?.trim() || `Shop & chat with ${website.brand_name} on WhatsApp.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      url: `https://sms.unfairsujon.shop/site/${slug}`,
      ...(brandImage ? { images: [{ url: brandImage }] } : {}),
    },
    twitter: {
      card: brandImage ? "summary_large_image" : "summary",
      title,
      description,
      ...(brandImage ? { images: [brandImage] } : {}),
    },
  };
}

interface WebsiteRow {
  id: string;
  account_id: string;
  slug: string;
  brand_name: string;
  category: "online_business" | "services" | "product_shop";
  tagline: string;
  description: string;
  whatsapp_number: string;
  accent_color: "emerald" | "cobalt" | "violet" | "amber" | "rose";
  language?: "en" | "bn";
  hero_title: string;
  hero_cta_text: string;
  announcement: string;
  logo_url: string;
  banner_url: string;
  contact_email: string;
  address: string;
  external_url?: string;
  redirect_enabled?: boolean;
  is_published: boolean;
}

interface ProductRow {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  currency: string | null;
  image_url: string | null;
}

const ACCENT_STYLES: Record<
  WebsiteRow["accent_color"],
  {
    badge: string;
    button: string;
    glow: string;
    border: string;
    banner: string;
  }
> = {
  emerald: {
    badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    button: "bg-emerald-500 hover:bg-emerald-400 text-slate-950",
    glow: "from-emerald-500/20 via-teal-500/10 to-transparent",
    border: "border-emerald-500/25",
    banner: "bg-emerald-500/15 border-emerald-500/30 text-emerald-200",
  },
  cobalt: {
    badge: "border-sky-500/30 bg-sky-500/10 text-sky-300",
    button: "bg-sky-500 hover:bg-sky-400 text-slate-950",
    glow: "from-sky-500/20 via-blue-500/10 to-transparent",
    border: "border-sky-500/25",
    banner: "bg-sky-500/15 border-sky-500/30 text-sky-200",
  },
  violet: {
    badge: "border-violet-500/30 bg-violet-500/10 text-violet-300",
    button: "bg-violet-500 hover:bg-violet-400 text-white",
    glow: "from-violet-500/20 via-fuchsia-500/10 to-transparent",
    border: "border-violet-500/25",
    banner: "bg-violet-500/15 border-violet-500/30 text-violet-200",
  },
  amber: {
    badge: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    button: "bg-amber-400 hover:bg-amber-300 text-slate-950",
    glow: "from-amber-500/20 via-orange-500/10 to-transparent",
    border: "border-amber-500/25",
    banner: "bg-amber-500/15 border-amber-500/30 text-amber-200",
  },
  rose: {
    badge: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    button: "bg-rose-500 hover:bg-rose-400 text-white",
    glow: "from-rose-500/20 via-pink-500/10 to-transparent",
    border: "border-rose-500/25",
    banner: "bg-rose-500/15 border-rose-500/30 text-rose-200",
  },
};

const CATEGORY_LABELS: Record<
  WebsiteRow["category"],
  {
    en: { title: string; defaultTagline: string; ctaLabel: string };
    bn: { title: string; defaultTagline: string; ctaLabel: string };
  }
> = {
  online_business: {
    en: {
      title: "Online Business",
      defaultTagline: "Trusted solutions & instant support on WhatsApp.",
      ctaLabel: "Chat on WhatsApp",
    },
    bn: {
      title: "অনলাইন বিজনেস",
      defaultTagline: "বিশ্বস্ত সমাধান এবং তাৎক্ষণিক WhatsApp সাপোর্ট।",
      ctaLabel: "WhatsApp-এ কথা বলুন",
    },
  },
  services: {
    en: {
      title: "Services & Consultation",
      defaultTagline: "Fast, reliable services tailored for your needs.",
      ctaLabel: "Book via WhatsApp",
    },
    bn: {
      title: "সার্ভিস ও কনসালটেশন",
      defaultTagline: "আপনার প্রয়োজন অনুযায়ী দ্রুত ও নির্ভরযোগ্য সার্ভিস।",
      ctaLabel: "WhatsApp-এ বুক করুন",
    },
  },
  product_shop: {
    en: {
      title: "Online Product Shop",
      defaultTagline: "Browse our featured products and order directly on WhatsApp.",
      ctaLabel: "Order on WhatsApp",
    },
    bn: {
      title: "অনলাইন প্রোডাক্ট শপ",
      defaultTagline: "পছন্দের প্রোডাক্ট দেখে সরাসরি WhatsApp-এ অর্ডার করুন।",
      ctaLabel: "WhatsApp-এ অর্ডার করুন",
    },
  },
};

export default async function PublicBrandWebsitePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ product?: string }>;
}) {
  const { slug } = await params;
  const { product: initialProductId } = await searchParams;
  const admin = supabaseAdmin();

  const { data: website } = await admin
    .from("account_websites")
    .select("*")
    .eq("slug", slug.toLowerCase())
    .maybeSingle<WebsiteRow>();

  if (!website) {
    notFound();
  }

  const { data: account } = await admin
    .from("accounts")
    .select(
      "trial_ends_at, subscription_active_until, is_banned, is_paused, message_quota_limit, messages_used_this_period"
    )
    .eq("id", website.account_id)
    .maybeSingle();

  const billing = account
    ? computeBillingStatus({ account, hasPendingSubmission: false })
    : null;
  const isLive =
    website.is_published &&
    (billing?.status === "active" || billing?.status === "trial");

  const lang: "en" | "bn" = website.language === "bn" ? "bn" : "en";
  const isBn = lang === "bn";

  if (!isLive) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
        <div className="uc-page-enter max-w-md rounded-3xl border border-slate-800 bg-slate-900/80 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <Globe className="size-7" />
          </div>
          <h1 className="text-xl font-semibold">{website.brand_name}</h1>
          <p className="mt-2 text-sm text-slate-400">
            {isBn
              ? "সাবস্ক্রিপশনের মেয়াদ শেষ হওয়ায় বা অ্যাকাউন্ট পজ থাকায় ওয়েবসাইটটি বর্তমানে অফলাইনে রয়েছে।"
              : "This website is currently offline because the owner's subscription has expired or been paused."}
          </p>
        </div>
      </main>
    );
  }

  if (
    website.redirect_enabled &&
    website.external_url &&
    (website.external_url.startsWith("https://") ||
      website.external_url.startsWith("http://"))
  ) {
    redirect(website.external_url);
  }

  const [{ data: products }, { data: waConfig }] = await Promise.all([
    admin
      .from("products")
      .select("id, name, description, price, currency, image_url, category, variants")
      .eq("account_id", website.account_id)
      .order("created_at", { ascending: false })
      .limit(36),
    admin
      .from("whatsapp_config")
      .select("display_phone_number")
      .eq("account_id", website.account_id)
      .not("display_phone_number", "is", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const style = ACCENT_STYLES[website.accent_color] ?? ACCENT_STYLES.emerald;
  const meta =
    (CATEGORY_LABELS[website.category] ?? CATEGORY_LABELS.online_business)[lang];
  const effectivePhone =
    website.whatsapp_number?.trim() ||
    waConfig?.display_phone_number?.trim() ||
    "";
  const cleanPhone = effectivePhone.replace(/[^\d]/g, "");
  const whatsappBaseUrl = cleanPhone ? `https://wa.me/${cleanPhone}` : null;
  const whatsappChatUrl = whatsappBaseUrl
    ? `${whatsappBaseUrl}?text=${encodeURIComponent(
        `Hi ${website.brand_name}, I saw your website and would like to know more.`
      )}`
    : null;
  const ctaText = website.hero_cta_text?.trim() || meta.ctaLabel;

  const CategoryIcon =
    website.category === "product_shop"
      ? ShoppingBag
      : website.category === "services"
        ? Briefcase
        : Store;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div
        className={`pointer-events-none fixed inset-x-0 top-0 h-96 bg-gradient-to-b ${style.glow}`}
      />

      {website.announcement && (
        <div
          className={`relative border-b px-4 py-2 text-center text-xs font-medium ${style.banner}`}
        >
          {website.announcement}
        </div>
      )}

      <header className="relative mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-3">
          {website.logo_url ? (
            <img
              src={website.logo_url}
              alt={website.brand_name}
              className="size-10 rounded-xl border border-slate-800 object-cover"
            />
          ) : (
            <div
              className={`flex size-10 items-center justify-center rounded-xl border ${style.badge}`}
            >
              <CategoryIcon className="size-5" />
            </div>
          )}
          <span className="text-lg font-bold tracking-tight">
            {website.brand_name}
          </span>
        </div>
        {whatsappChatUrl && (
          <a
            href={whatsappChatUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${style.button}`}
          >
            <MessageCircle className="size-4" />
            {ctaText}
          </a>
        )}
      </header>

      <main className="relative mx-auto max-w-5xl space-y-12 px-6 pb-20 pt-4">
        <section
          className={`uc-page-enter overflow-hidden rounded-3xl border ${style.border} bg-slate-900/70 shadow-2xl backdrop-blur`}
        >
          {website.banner_url && (
            <div className="h-52 w-full overflow-hidden border-b border-slate-800 sm:h-64">
              <img
                src={website.banner_url}
                alt={website.brand_name}
                className="h-full w-full object-cover"
              />
            </div>
          )}
          <div className="p-8 md:p-12">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${style.badge}`}
            >
              <Sparkles className="size-3.5" />
              {meta.title}
            </span>
            <h1 className="mt-4 text-3xl font-bold tracking-tight text-white md:text-5xl">
              {website.hero_title?.trim() || website.brand_name}
            </h1>
            <p className="mt-4 max-w-2xl text-base text-slate-300 md:text-lg">
              {website.tagline || meta.defaultTagline}
            </p>
            {website.description && (
              <p className="mt-4 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-slate-400">
                {website.description}
              </p>
            )}
            {whatsappChatUrl && (
              <div className="mt-8 flex flex-wrap gap-3">
                <a
                  href={whatsappChatUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold shadow-lg transition ${style.button}`}
                >
                  <MessageCircle className="size-4" />
                  {ctaText}
                </a>
              </div>
            )}
          </div>
        </section>

        {(products ?? []).length > 0 && (
          <StorefrontClient
            brandName={website.brand_name}
            slug={website.slug}
            category={website.category}
            language={lang}
            products={(products ?? []) as StorefrontProduct[]}
            whatsappBaseUrl={whatsappBaseUrl}
            buttonClass={style.button}
            badgeClass={style.badge}
            initialProductId={initialProductId ?? null}
          />
        )}

        <section className="grid gap-4 sm:grid-cols-3">
          {(isBn
            ? [
                "তাৎক্ষণিক WhatsApp সাপোর্ট",
                "ভেরিফাইড বিজনেস প্রোফাইল",
                "দ্রুত অর্ডার ও রেসপন্স",
              ]
            : [
                "Instant WhatsApp Support",
                "Verified Business Profile",
                "Fast Order & Inquiry Response",
              ]
          ).map((item) => (
            <div
              key={item}
              className="flex items-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4 text-sm text-slate-300"
            >
              <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
              <span>{item}</span>
            </div>
          ))}
        </section>

        {(whatsappChatUrl || website.contact_email || website.address) && (
          <section className="flex flex-wrap items-center gap-6 rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-300">
            {whatsappChatUrl && (
              <a
                href={whatsappChatUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 font-medium text-emerald-400 hover:underline"
              >
                <MessageCircle className="size-4" />
                <span>WhatsApp: {effectivePhone}</span>
              </a>
            )}
            {website.contact_email && (
              <div className="flex items-center gap-2">
                <Mail className="size-4 text-slate-400" />
                <span>{website.contact_email}</span>
              </div>
            )}
            {website.address && (
              <div className="flex items-center gap-2">
                <MapPin className="size-4 text-slate-400" />
                <span>{website.address}</span>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        {website.brand_name} · Powered by UNFAIR CHART
      </footer>
    </div>
  );
}
