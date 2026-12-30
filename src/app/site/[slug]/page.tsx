import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { computeBillingStatus } from "@/lib/billing/status";
import {
  Briefcase,
  CheckCircle2,
  Globe,
  MessageCircle,
  ShoppingBag,
  Sparkles,
  Store,
} from "lucide-react";

export const dynamic = "force-dynamic";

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
  is_published: boolean;
}

interface ProductRow {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  currency: string | null;
}

const ACCENT_STYLES: Record<
  WebsiteRow["accent_color"],
  {
    badge: string;
    button: string;
    glow: string;
    border: string;
  }
> = {
  emerald: {
    badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    button: "bg-emerald-500 hover:bg-emerald-400 text-slate-950",
    glow: "from-emerald-500/20 via-teal-500/10 to-transparent",
    border: "border-emerald-500/25",
  },
  cobalt: {
    badge: "border-sky-500/30 bg-sky-500/10 text-sky-300",
    button: "bg-sky-500 hover:bg-sky-400 text-slate-950",
    glow: "from-sky-500/20 via-blue-500/10 to-transparent",
    border: "border-sky-500/25",
  },
  violet: {
    badge: "border-violet-500/30 bg-violet-500/10 text-violet-300",
    button: "bg-violet-500 hover:bg-violet-400 text-white",
    glow: "from-violet-500/20 via-fuchsia-500/10 to-transparent",
    border: "border-violet-500/25",
  },
  amber: {
    badge: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    button: "bg-amber-400 hover:bg-amber-300 text-slate-950",
    glow: "from-amber-500/20 via-orange-500/10 to-transparent",
    border: "border-amber-500/25",
  },
  rose: {
    badge: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    button: "bg-rose-500 hover:bg-rose-400 text-white",
    glow: "from-rose-500/20 via-pink-500/10 to-transparent",
    border: "border-rose-500/25",
  },
};

const CATEGORY_LABELS: Record<
  WebsiteRow["category"],
  { title: string; defaultTagline: string; ctaLabel: string }
> = {
  online_business: {
    title: "Online Business",
    defaultTagline: "Trusted solutions & instant support on WhatsApp.",
    ctaLabel: "Chat on WhatsApp",
  },
  services: {
    title: "Services & Consultation",
    defaultTagline: "Fast, reliable services tailored for your needs.",
    ctaLabel: "Book via WhatsApp",
  },
  product_shop: {
    title: "Online Product Shop",
    defaultTagline: "Browse our featured products and order directly on WhatsApp.",
    ctaLabel: "Order on WhatsApp",
  },
};

export default async function PublicBrandWebsitePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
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

  if (!isLive) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
        <div className="uc-page-enter max-w-md rounded-3xl border border-slate-800 bg-slate-900/80 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <Globe className="size-7" />
          </div>
          <h1 className="text-xl font-semibold">{website.brand_name}</h1>
          <p className="mt-2 text-sm text-slate-400">
            This website is currently offline because the owner&apos;s
            subscription has expired or been paused.
          </p>
        </div>
      </main>
    );
  }

  const { data: products } = await admin
    .from("products")
    .select("id, name, description, price, currency")
    .eq("account_id", website.account_id)
    .order("created_at", { ascending: false })
    .limit(12);

  const style = ACCENT_STYLES[website.accent_color] ?? ACCENT_STYLES.emerald;
  const meta = CATEGORY_LABELS[website.category] ?? CATEGORY_LABELS.online_business;
  const cleanPhone = website.whatsapp_number.replace(/[^\d]/g, "");
  const whatsappBaseUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}`
    : null;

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

      <header className="relative mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-3">
          <div
            className={`flex size-10 items-center justify-center rounded-xl border ${style.badge}`}
          >
            <CategoryIcon className="size-5" />
          </div>
          <span className="text-lg font-bold tracking-tight">
            {website.brand_name}
          </span>
        </div>
        {whatsappBaseUrl && (
          <a
            href={whatsappBaseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${style.button}`}
          >
            <MessageCircle className="size-4" />
            {meta.ctaLabel}
          </a>
        )}
      </header>

      <main className="relative mx-auto max-w-5xl space-y-12 px-6 pb-20 pt-8">
        <section
          className={`uc-page-enter rounded-3xl border ${style.border} bg-slate-900/70 p-8 shadow-2xl backdrop-blur md:p-12`}
        >
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${style.badge}`}
          >
            <Sparkles className="size-3.5" />
            {meta.title}
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-white md:text-5xl">
            {website.brand_name}
          </h1>
          <p className="mt-4 max-w-2xl text-base text-slate-300 md:text-lg">
            {website.tagline || meta.defaultTagline}
          </p>
          {website.description && (
            <p className="mt-4 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-slate-400">
              {website.description}
            </p>
          )}
          {whatsappBaseUrl && (
            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href={whatsappBaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold shadow-lg transition ${style.button}`}
              >
                <MessageCircle className="size-4" />
                {meta.ctaLabel}
              </a>
            </div>
          )}
        </section>

        {(products ?? []).length > 0 && (
          <section className="uc-page-enter space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-white">
                {website.category === "services"
                  ? "Available Services & Packages"
                  : "Featured Products"}
              </h2>
              <span className="text-xs text-slate-400">
                {(products ?? []).length} items
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(products as ProductRow[]).map((product) => {
                const orderUrl = whatsappBaseUrl
                  ? `${whatsappBaseUrl}?text=${encodeURIComponent(
                      `Hi ${website.brand_name}, I would like to order: ${product.name}`
                    )}`
                  : null;
                return (
                  <div
                    key={product.id}
                    className="uc-card-interactive flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-md"
                  >
                    <div>
                      <h3 className="font-semibold text-white">
                        {product.name}
                      </h3>
                      {product.description && (
                        <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-400">
                          {product.description}
                        </p>
                      )}
                    </div>
                    <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-4">
                      <span className="text-base font-bold text-white">
                        {product.price != null
                          ? `${product.currency || "BDT"} ${product.price.toLocaleString()}`
                          : "Contact for price"}
                      </span>
                      {orderUrl && (
                        <a
                          href={orderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${style.button}`}
                        >
                          <MessageCircle className="size-3.5" />
                          Order
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="grid gap-4 sm:grid-cols-3">
          {[
            "Instant WhatsApp Support",
            "Verified Business Profile",
            "Fast Order & Inquiry Response",
          ].map((item) => (
            <div
              key={item}
              className="flex items-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4 text-sm text-slate-300"
            >
              <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
              <span>{item}</span>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        Powered by UNFAIR CHART
      </footer>
    </div>
  );
}
