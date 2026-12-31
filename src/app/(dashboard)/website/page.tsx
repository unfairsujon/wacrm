"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Briefcase,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Loader2,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  MEDIA_MAX_BYTES_BY_KIND,
  uploadAccountMedia,
} from "@/lib/storage/upload-media";
import { toast } from "sonner";

type Category = "online_business" | "services" | "product_shop";
type AccentColor = "emerald" | "cobalt" | "violet" | "amber" | "rose";
type WebsiteLanguage = "en" | "bn";

interface WebsiteData {
  id: string;
  slug: string;
  brand_name: string;
  category: Category;
  tagline: string;
  description: string;
  whatsapp_number: string;
  accent_color: AccentColor;
  language?: WebsiteLanguage;
  hero_title: string;
  hero_cta_text: string;
  announcement: string;
  logo_url: string;
  banner_url: string;
  contact_email: string;
  address: string;
  external_url?: string;
  redirect_enabled?: boolean;
  last_synced_at?: string | null;
  is_published: boolean;
}

interface ProductVariant {
  label: string;
  price: number | null;
}

interface ProductItem {
  id: string;
  name: string;
  description: string;
  price: number | null;
  currency: string;
  image_url: string;
  is_featured: boolean;
  category?: string;
  variants?: ProductVariant[];
}

const CATEGORIES: {
  value: Category;
  title: string;
  subtitle: string;
  icon: typeof Store;
}[] = [
  {
    value: "online_business",
    title: "Online Business",
    subtitle: "Brand showcase with instant WhatsApp inquiry",
    icon: Store,
  },
  {
    value: "services",
    title: "Services & Selling",
    subtitle: "Highlight services & book clients on WhatsApp",
    icon: Briefcase,
  },
  {
    value: "product_shop",
    title: "Online Product Shop",
    subtitle: "Full storefront with prices & 1-click WhatsApp order",
    icon: ShoppingBag,
  },
];

const ACCENTS: { value: AccentColor; label: string; dot: string }[] = [
  { value: "emerald", label: "Emerald", dot: "bg-emerald-500" },
  { value: "cobalt", label: "Cobalt", dot: "bg-sky-500" },
  { value: "violet", label: "Violet", dot: "bg-violet-500" },
  { value: "amber", label: "Amber", dot: "bg-amber-400" },
  { value: "rose", label: "Rose", dot: "bg-rose-500" },
];

const PUBLIC_HOST = "https://sms.unfairsujon.shop";

interface WebsiteTemplate {
  id: string;
  name: string;
  category: Category;
  accentColor: AccentColor;
  heroTitle: string;
  tagline: string;
  announcement: string;
  heroCtaText: string;
  description: string;
}

const WEBSITE_TEMPLATES: WebsiteTemplate[] = [
  {
    id: "product_shop",
    name: "Online Product Shop",
    category: "product_shop",
    accentColor: "emerald",
    heroTitle: "Quality Products Delivered Fast",
    tagline: "Browse our curated catalog and order directly on WhatsApp in seconds.",
    announcement: "Cash on Delivery & Instant WhatsApp Order Confirmation!",
    heroCtaText: "Order on WhatsApp",
    description: "We offer verified products with fast nationwide delivery and dedicated WhatsApp customer support.",
  },
  {
    id: "digital_store",
    name: "Digital & Panel Store",
    category: "product_shop",
    accentColor: "cobalt",
    heroTitle: "Instant Digital Delivery 24/7",
    tagline: "Premium panels, subscriptions, and digital tools with instant activation.",
    announcement: "24/7 Automated Support & Instant Setup via WhatsApp",
    heroCtaText: "Buy Now on WhatsApp",
    description: "Trusted digital store offering instant delivery, full setup guidance, and reliable after-sales support.",
  },
  {
    id: "services",
    name: "Services & Selling Agency",
    category: "services",
    accentColor: "violet",
    heroTitle: "Professional Services Tailored For You",
    tagline: "Book a consultation or order custom service packages directly on WhatsApp.",
    announcement: "Free 1-on-1 Consultation Available Today",
    heroCtaText: "Book on WhatsApp",
    description: "Expert team ready to help grow your business with transparent pricing and fast turnaround.",
  },
  {
    id: "online_business",
    name: "Modern Online Business",
    category: "online_business",
    accentColor: "amber",
    heroTitle: "Trusted Solutions For Your Everyday Needs",
    tagline: "Connect with our team directly on WhatsApp for pricing, demos, and support.",
    announcement: "Special Launch Offers Live Now!",
    heroCtaText: "Chat on WhatsApp",
    description: "Your one-stop online destination for reliable products, services, and instant customer care.",
  },
];

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export default function WebsiteBuilderPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);

  const [website, setWebsite] = useState<WebsiteData | null>(null);
  const [isSubscriptionActive, setIsSubscriptionActive] = useState(true);
  const [billingStatus, setBillingStatus] = useState("active");
  const [connectedWaNumber, setConnectedWaNumber] = useState("");

  // Website customization fields
  const [brandName, setBrandName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [category, setCategory] = useState<Category>("online_business");
  const [heroTitle, setHeroTitle] = useState("");
  const [heroCtaText, setHeroCtaText] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [address, setAddress] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [accentColor, setAccentColor] = useState<AccentColor>("emerald");
  const [language, setLanguage] = useState<WebsiteLanguage>("en");
  const [externalUrl, setExternalUrl] = useState("");
  const [redirectEnabled, setRedirectEnabled] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncingAi, setSyncingAi] = useState(false);
  const [isPublished, setIsPublished] = useState(true);

  // Products management state
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodName, setProdName] = useState("");
  const [prodPrice, setProdPrice] = useState("");
  const [prodCurrency, setProdCurrency] = useState("BDT");
  const [prodImageUrl, setProdImageUrl] = useState("");
  const [prodDescription, setProdDescription] = useState("");
  const [prodCategory, setProdCategory] = useState("");
  const [prodVariants, setProdVariants] = useState<
    { label: string; price: string }[]
  >([]);
  const [prodSaving, setProdSaving] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState<
    "product" | "logo" | "banner" | null
  >(null);

  const handleGalleryUpload = async (
    file: File | undefined,
    target: "product" | "logo" | "banner"
  ) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (JPG, PNG, WebP)");
      return;
    }
    if (file.size > MEDIA_MAX_BYTES_BY_KIND.image) {
      toast.error("Image must be 5 MB or smaller");
      return;
    }
    setUploadingTarget(target);
    try {
      const { publicUrl } = await uploadAccountMedia("chat-media", file);
      if (target === "product") setProdImageUrl(publicUrl);
      if (target === "logo") setLogoUrl(publicUrl);
      if (target === "banner") setBannerUrl(publicUrl);
      toast.success("Image uploaded from gallery!");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to upload image"
      );
    } finally {
      setUploadingTarget(null);
    }
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [siteRes, prodRes] = await Promise.all([
        fetch("/api/website"),
        fetch("/api/products"),
      ]);
      if (!siteRes.ok) throw new Error("Failed to load website settings");
      const data = await siteRes.json();
      setIsSubscriptionActive(Boolean(data.isSubscriptionActive));
      setBillingStatus(data.billingStatus ?? "expired");
      const apiPhone = data.connectedWhatsappNumber ?? "";
      setConnectedWaNumber(apiPhone);

      if (data.website) {
        const w: WebsiteData = data.website;
        setWebsite(w);
        setBrandName(w.brand_name);
        setSlug(w.slug);
        setSlugEdited(true);
        setCategory(w.category);
        setHeroTitle(w.hero_title ?? "");
        setHeroCtaText(w.hero_cta_text ?? "");
        setAnnouncement(w.announcement ?? "");
        setTagline(w.tagline ?? "");
        setDescription(w.description ?? "");
        setWhatsappNumber(w.whatsapp_number || apiPhone);
        setContactEmail(w.contact_email ?? "");
        setAddress(w.address ?? "");
        setLogoUrl(w.logo_url ?? "");
        setBannerUrl(w.banner_url ?? "");
        setAccentColor(w.accent_color ?? "emerald");
        setLanguage(w.language === "bn" ? "bn" : "en");
        setExternalUrl(w.external_url ?? "");
        setRedirectEnabled(Boolean(w.redirect_enabled));
        setLastSyncedAt(w.last_synced_at ?? null);
        setIsPublished(w.is_published);
      } else {
        setWebsite(null);
        const initialName = data.accountName || "";
        setBrandName(initialName);
        setSlug(toSlug(initialName));
        setSlugEdited(false);
        setWhatsappNumber(apiPhone);
      }

      if (prodRes.ok) {
        const prodData = await prodRes.json();
        setProducts(Array.isArray(prodData.products) ? prodData.products : []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load website");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSyncExternalAi = async () => {
    if (!externalUrl.trim()) {
      toast.error("Please enter your existing website URL first");
      return;
    }
    setSyncingAi(true);
    try {
      const res = await fetch("/api/website/sync-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ externalUrl: externalUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not sync website to AI Agent");
        return;
      }
      setLastSyncedAt(data.lastSyncedAt ?? new Date().toISOString());
      toast.success(
        "Website products & details synced to your AI Agent Knowledge Base!"
      );
    } catch {
      toast.error("Network error while syncing website");
    } finally {
      setSyncingAi(false);
    }
  };

  const applyTemplate = (tpl: WebsiteTemplate) => {
    setCategory(tpl.category);
    setAccentColor(tpl.accentColor);
    setHeroTitle(tpl.heroTitle);
    setTagline(tpl.tagline);
    setAnnouncement(tpl.announcement);
    setHeroCtaText(tpl.heroCtaText);
    setDescription(tpl.description);
    toast.success(`Applied "${tpl.name}" template! Review & save to go live.`);
  };

  const handleBrandChange = (value: string) => {
    setBrandName(value);
    if (!slugEdited && !website) {
      setSlug(toSlug(value));
    }
  };

  const handleSaveWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) {
      toast.error("Please enter your brand name");
      return;
    }
    setSaving(true);
    try {
      const method = website ? "PATCH" : "POST";
      const res = await fetch("/api/website", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandName,
          slug: slug || toSlug(brandName),
          category,
          heroTitle,
          heroCtaText,
          announcement,
          tagline,
          description,
          whatsappNumber,
          contactEmail,
          address,
          logoUrl,
          bannerUrl,
          accentColor,
          language,
          externalUrl,
          redirectEnabled,
          isPublished,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        toast.error(body.error || "Could not save website");
        return;
      }
      setWebsite(body.website);
      setSlug(body.website.slug);
      toast.success(
        website
          ? "Website updated successfully!"
          : "Your brand website is now live!"
      );
    } catch {
      toast.error("Network error while saving website");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWebsite = async () => {
    if (!website) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/website", { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json();
        toast.error(body.error || "Could not delete website");
        return;
      }
      toast.success("Website removed. You can create a new one anytime.");
      await loadAll();
    } finally {
      setDeleting(false);
    }
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setProdName("");
    setProdPrice("");
    setProdCurrency("BDT");
    setProdImageUrl("");
    setProdDescription("");
    setProdCategory("");
    setProdVariants([]);
  };

  const startEditProduct = (p: ProductItem) => {
    setEditingProductId(p.id);
    setProdName(p.name);
    setProdPrice(p.price !== null ? String(p.price) : "");
    setProdCurrency(p.currency || "BDT");
    setProdImageUrl(p.image_url || "");
    setProdDescription(p.description || "");
    setProdCategory(p.category || "");
    setProdVariants(
      Array.isArray(p.variants)
        ? p.variants.map((v) => ({
            label: v.label,
            price: v.price !== null && v.price !== undefined ? String(v.price) : "",
          }))
        : []
    );
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodName.trim()) {
      toast.error("Product or service name is required");
      return;
    }
    setProdSaving(true);
    try {
      const url = editingProductId
        ? `/api/products/${editingProductId}`
        : "/api/products";
      const method = editingProductId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: prodName.trim(),
          price: prodPrice.trim() ? Number(prodPrice) : null,
          currency: prodCurrency.trim() || "BDT",
          image_url: prodImageUrl.trim(),
          description: prodDescription.trim(),
          category: prodCategory.trim(),
          variants: prodVariants
            .filter((v) => v.label.trim())
            .map((v) => ({
              label: v.label.trim(),
              price: v.price.trim() ? Number(v.price) : null,
            })),
          is_featured: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not save product");
        return;
      }
      toast.success(
        editingProductId
          ? "Product updated on your website!"
          : "Product added to your website!"
      );
      resetProductForm();
      const refreshed = await fetch("/api/products");
      if (refreshed.ok) {
        const list = await refreshed.json();
        setProducts(Array.isArray(list.products) ? list.products : []);
      }
    } catch {
      toast.error("Failed to save product");
    } finally {
      setProdSaving(false);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      const res = await fetch(`/api/products/${id}`, { method: "DELETE" });
      if (!res.ok) {
        toast.error("Could not delete product");
        return;
      }
      setProducts((prev) => prev.filter((item) => item.id !== id));
      if (editingProductId === id) resetProductForm();
      toast.success("Product removed");
    } catch {
      toast.error("Could not delete product");
    }
  };

  const liveUrl = website
    ? `${PUBLIC_HOST}/site/${website.slug}`
    : `${PUBLIC_HOST}/site/${slug || "your-brand"}`;

  const copyLink = async () => {
    await navigator.clipboard.writeText(liveUrl);
    setCopied(true);
    toast.success("Website link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Globe className="size-6 text-primary" />
            1-Click Brand Website Studio
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Customize your brand storefront on{" "}
            <span className="font-mono text-foreground">sms.unfairsujon.shop</span>{" "}
            and add products with prices &amp; photos.
          </p>
        </div>
        {website && (
          <Badge
            variant={
              isSubscriptionActive && website.is_published
                ? "default"
                : "destructive"
            }
            className="w-fit"
          >
            {!isSubscriptionActive
              ? `Offline (${billingStatus})`
              : website.is_published
                ? "Live Online"
                : "Unpublished"}
          </Badge>
        )}
      </div>

      {!isSubscriptionActive && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Your subscription is currently <strong>{billingStatus}</strong>. Your
          public website stays offline until your subscription is active.
        </div>
      )}

      {website && (
        <Card className="uc-card-interactive border-primary/25">
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Your live website URL
              </p>
              <p className="mt-1 truncate font-mono text-sm font-semibold text-primary">
                {liveUrl}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={copyLink}>
                {copied ? (
                  <Check className="mr-1.5 size-4 text-emerald-400" />
                ) : (
                  <Copy className="mr-1.5 size-4" />
                )}
                {copied ? "Copied" : "Copy link"}
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  window.open(
                    `/site/${website.slug}`,
                    "_blank",
                    "noopener,noreferrer"
                  )
                }
              >
                <ExternalLink className="mr-1.5 size-4" />
                Open website
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue={website ? "products" : "design"} className="w-full">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="design" className="gap-2">
            <Sparkles className="size-4" />
            Design &amp; Branding
          </TabsTrigger>
          <TabsTrigger value="products" className="gap-2">
            <Package className="size-4" />
            Products &amp; Prices ({products.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="design" className="uc-page-enter pt-4">
          <form onSubmit={handleSaveWebsite}>
            <Card>
              <CardHeader>
                <CardTitle>
                  {website ? "Customize your website" : "Create your website in 1 click"}
                </CardTitle>
                <CardDescription>
                  Personalize your brand header, category, colors, and contact details.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
                  <div className="flex flex-col gap-1">
                    <Label className="text-sm font-semibold text-foreground">
                      Already have a website? Connect &amp; Sync to AI Agent
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Paste your existing website URL (e.g. https://unfairsujon.shop). Your AI Agent will read its products &amp; prices automatically, and you can redirect your short link there.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      placeholder="https://your-existing-website.com"
                      className="min-w-[220px] flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleSyncExternalAi}
                      disabled={syncingAi || !externalUrl.trim()}
                      className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                    >
                      {syncingAi ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" />
                      ) : (
                        <Sparkles className="mr-1.5 size-4" />
                      )}
                      {syncingAi ? "Syncing..." : "Sync Website to AI Agent"}
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="flex items-center gap-2 text-xs text-foreground">
                      <Switch
                        checked={redirectEnabled}
                        onCheckedChange={setRedirectEnabled}
                      />
                      <span>
                        Redirect my <span className="font-mono">sms.unfairsujon.shop/site/{slug || "brand"}</span> link to this website
                      </span>
                    </label>
                    {lastSyncedAt && (
                      <span className="text-[11px] text-emerald-400">
                        Synced to AI: {new Date(lastSyncedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>1-Click Ready-Made Templates</Label>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    {WEBSITE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl)}
                        className="flex flex-col items-start gap-1 rounded-xl border border-border bg-card-2 p-3 text-left transition hover:border-primary/60 hover:bg-primary/5"
                      >
                        <span className="text-xs font-semibold text-primary">
                          Use template →
                        </span>
                        <span className="text-sm font-semibold">{tpl.name}</span>
                        <span className="line-clamp-2 text-[11px] text-muted-foreground">
                          {tpl.tagline}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Select business category</Label>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {CATEGORIES.map((item) => {
                      const Icon = item.icon;
                      const active = category === item.value;
                      return (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => setCategory(item.value)}
                          className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition ${
                            active
                              ? "border-primary bg-primary/10 shadow-sm"
                              : "border-border bg-card-2 hover:border-primary/40"
                          }`}
                        >
                          <Icon
                            className={`size-5 ${
                              active ? "text-primary" : "text-muted-foreground"
                            }`}
                          />
                          <div>
                            <p className="text-sm font-semibold">{item.title}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {item.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="brandName">Brand / Business name</Label>
                    <Input
                      id="brandName"
                      value={brandName}
                      onChange={(e) => handleBrandChange(e.target.value)}
                      placeholder="e.g. Unfair Store"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="slug">Website URL name</Label>
                    <Input
                      id="slug"
                      value={slug}
                      onChange={(e) => {
                        setSlugEdited(true);
                        setSlug(toSlug(e.target.value));
                      }}
                      placeholder="unfair-store"
                    />
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {PUBLIC_HOST}/site/{slug || "your-brand"}
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="heroTitle">Hero headline (optional)</Label>
                    <Input
                      id="heroTitle"
                      value={heroTitle}
                      onChange={(e) => setHeroTitle(e.target.value)}
                      placeholder="e.g. Premium Digital Services & Products"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="heroCtaText">Main button text</Label>
                    <Input
                      id="heroCtaText"
                      value={heroCtaText}
                      onChange={(e) => setHeroCtaText(e.target.value)}
                      placeholder="e.g. Order on WhatsApp"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="announcement">Top announcement banner (optional)</Label>
                  <Input
                    id="announcement"
                    value={announcement}
                    onChange={(e) => setAnnouncement(e.target.value)}
                    placeholder="e.g. 20% OFF Today — Instant Delivery on WhatsApp!"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="whatsappNumber">WhatsApp order/support number</Label>
                      {connectedWaNumber && whatsappNumber !== connectedWaNumber && (
                        <button
                          type="button"
                          onClick={() => setWhatsappNumber(connectedWaNumber)}
                          className="text-[11px] font-medium text-primary hover:underline"
                        >
                          Use API number ({connectedWaNumber})
                        </button>
                      )}
                    </div>
                    <Input
                      id="whatsappNumber"
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      placeholder="+8801XXXXXXXXX"
                    />
                    {connectedWaNumber && (
                      <p className="text-[11px] text-muted-foreground">
                        Connected API number: <span className="font-mono">{connectedWaNumber}</span>
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label>Website theme accent</Label>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {ACCENTS.map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => setAccentColor(item.value)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                            accentColor === item.value
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border text-muted-foreground hover:border-primary/40"
                          }`}
                        >
                          <span className={`size-2.5 rounded-full ${item.dot}`} />
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Website Language (বাংলা / English)</Label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {([
                      { value: "bn", label: "বাংলা (Bengali)" },
                      { value: "en", label: "English" },
                    ] as const).map((lang) => (
                      <button
                        key={lang.value}
                        type="button"
                        onClick={() => setLanguage(lang.value)}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
                          language === lang.value
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:border-primary/40"
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Choose whether your public website displays in Bengali or English.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="logoUrl">Logo image (upload or URL)</Label>
                    <div className="flex gap-2">
                      <Input
                        id="logoUrl"
                        value={logoUrl}
                        onChange={(e) => setLogoUrl(e.target.value)}
                        placeholder="https://... or upload"
                      />
                      <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card-2 px-3 text-xs font-medium hover:border-primary/50">
                        {uploadingTarget === "logo" ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="size-3.5" />
                        )}
                        Upload
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={uploadingTarget !== null}
                          onChange={(e) => {
                            void handleGalleryUpload(e.target.files?.[0], "logo");
                            e.currentTarget.value = "";
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bannerUrl">Hero banner (upload or URL)</Label>
                    <div className="flex gap-2">
                      <Input
                        id="bannerUrl"
                        value={bannerUrl}
                        onChange={(e) => setBannerUrl(e.target.value)}
                        placeholder="https://... or upload"
                      />
                      <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card-2 px-3 text-xs font-medium hover:border-primary/50">
                        {uploadingTarget === "banner" ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="size-3.5" />
                        )}
                        Upload
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={uploadingTarget !== null}
                          onChange={(e) => {
                            void handleGalleryUpload(e.target.files?.[0], "banner");
                            e.currentTarget.value = "";
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="contactEmail">Support email (optional)</Label>
                    <Input
                      id="contactEmail"
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="support@yourbrand.com"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="address">Business location / address (optional)</Label>
                    <Input
                      id="address"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Dhaka, Bangladesh"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tagline">Short tagline</Label>
                  <Input
                    id="tagline"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="Fast delivery & 24/7 WhatsApp support"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="description">About your business</Label>
                  <Textarea
                    id="description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe what you sell or offer..."
                  />
                </div>

                {website && (
                  <div className="flex items-center justify-between rounded-xl border border-border p-3.5">
                    <div>
                      <p className="text-sm font-medium">Publish website publicly</p>
                      <p className="text-xs text-muted-foreground">
                        Turn off temporarily without deleting your setup.
                      </p>
                    </div>
                    <Switch
                      checked={isPublished}
                      onCheckedChange={setIsPublished}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  {website ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleDeleteWebsite}
                      disabled={deleting}
                    >
                      {deleting ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" />
                      ) : (
                        <Trash2 className="mr-1.5 size-4" />
                      )}
                      Delete website
                    </Button>
                  ) : (
                    <span />
                  )}

                  <Button type="submit" disabled={saving}>
                    {saving ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : (
                      <Sparkles className="mr-2 size-4" />
                    )}
                    {website ? "Save website changes" : "Create website in 1 click"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>
        </TabsContent>

        <TabsContent value="products" className="uc-page-enter space-y-6 pt-4">
          <form onSubmit={handleSaveProduct}>
            <Card>
              <CardHeader>
                <CardTitle>
                  {editingProductId
                    ? "Edit product / service"
                    : "Add product or service to your website"}
                </CardTitle>
                <CardDescription>
                  Everything you add here appears immediately on your live website with a 1-click WhatsApp order button.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="prodName">Product / Service name</Label>
                    <Input
                      id="prodName"
                      value={prodName}
                      onChange={(e) => setProdName(e.target.value)}
                      placeholder="e.g. Android Non-Root Panel"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2 space-y-1.5">
                      <Label htmlFor="prodPrice">Price</Label>
                      <Input
                        id="prodPrice"
                        type="number"
                        min={0}
                        step="0.01"
                        value={prodPrice}
                        onChange={(e) => setProdPrice(e.target.value)}
                        placeholder="500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="prodCurrency">Currency</Label>
                      <select
                        id="prodCurrency"
                        className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                        value={prodCurrency}
                        onChange={(e) => setProdCurrency(e.target.value)}
                      >
                        <option value="BDT">BDT</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <Label className="text-foreground">Multiple Pricing / Sizes / Colors</Label>
                      <p className="text-[11px] text-muted-foreground">
                        Add multiple prices for different sizes (M, L, XL), durations (1 Month, Lifetime), or grades.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                      onClick={() =>
                        setProdVariants((prev) => [...prev, { label: "", price: "" }])
                      }
                    >
                      <Plus className="mr-1 size-3.5" />
                      Add Price Option
                    </Button>
                  </div>
                  {prodVariants.map((variant, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_120px_auto] gap-2">
                      <Input
                        value={variant.label}
                        onChange={(e) =>
                          setProdVariants((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, label: e.target.value } : row
                            )
                          )
                        }
                        placeholder="e.g. Size L - Black / 1 Month / Premium"
                      />
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={variant.price}
                        onChange={(e) =>
                          setProdVariants((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, price: e.target.value } : row
                            )
                          )
                        }
                        placeholder="Price"
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          setProdVariants((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prodImageUrl">Product photo (upload from gallery or paste URL)</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-3.5 text-xs font-semibold text-primary transition hover:bg-primary/20">
                      {uploadingTarget === "product" ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <ImageIcon className="size-4" />
                      )}
                      {uploadingTarget === "product" ? "Uploading..." : "Choose from Gallery"}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingTarget !== null}
                        onChange={(e) => {
                          void handleGalleryUpload(e.target.files?.[0], "product");
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                    <Input
                      id="prodImageUrl"
                      className="min-w-[200px] flex-1"
                      value={prodImageUrl}
                      onChange={(e) => setProdImageUrl(e.target.value)}
                      placeholder="Or paste image URL (https://...)"
                    />
                  </div>
                  {prodImageUrl && (
                    <img
                      src={prodImageUrl}
                      alt="Product preview"
                      className="mt-2 h-24 w-24 rounded-lg border border-border object-cover"
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prodCategory">Product category (optional)</Label>
                  <Input
                    id="prodCategory"
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    placeholder="e.g. Clothing, Digital Panel, Electronics, Services"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prodDescription">Description</Label>
                  <Textarea
                    id="prodDescription"
                    rows={2}
                    value={prodDescription}
                    onChange={(e) => setProdDescription(e.target.value)}
                    placeholder="Key features, delivery time, warranty..."
                  />
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  {editingProductId && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={resetProductForm}
                    >
                      Cancel edit
                    </Button>
                  )}
                  <Button type="submit" disabled={prodSaving}>
                    {prodSaving ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : (
                      <Plus className="mr-2 size-4" />
                    )}
                    {editingProductId ? "Update product" : "Add to website"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>

          <Card>
            <CardHeader>
              <CardTitle>Your website products ({products.length})</CardTitle>
              <CardDescription>
                Manage items shown on your storefront.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {products.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  No products added yet. Use the form above to add your first product or service!
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {products.map((item) => (
                    <div
                      key={item.id}
                      className="uc-card-interactive flex flex-col justify-between rounded-xl border border-border bg-card-2 p-4"
                    >
                      <div className="space-y-2.5">
                        {item.image_url ? (
                          <img
                            src={item.image_url}
                            alt={item.name}
                            className="h-36 w-full rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-24 w-full items-center justify-center rounded-lg border border-dashed border-border bg-background/40 text-muted-foreground">
                            <ImageIcon className="size-6 opacity-50" />
                          </div>
                        )}
                        <div>
                          {item.category && (
                            <Badge variant="outline" className="mb-1 text-[10px]">
                              {item.category}
                            </Badge>
                          )}
                          <p className="font-semibold text-foreground">{item.name}</p>
                          <p className="mt-0.5 text-sm font-bold text-primary">
                            {item.price !== null
                              ? `${item.currency || "BDT"} ${Number(item.price).toLocaleString()}`
                              : item.variants?.length
                                ? `${item.currency || "BDT"} ${Math.min(...item.variants.map((v) => v.price ?? 0)).toLocaleString()}+`
                                : "Contact for price"}
                          </p>
                          {item.variants && item.variants.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {item.variants.map((v, idx) => (
                                <span
                                  key={idx}
                                  className="rounded border border-border bg-background/60 px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                >
                                  {v.label}
                                  {v.price !== null ? ` (${v.price})` : ""}
                                </span>
                              ))}
                            </div>
                          )}
                          {item.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-4 flex gap-2 border-t border-border pt-3">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => startEditProduct(item)}
                        >
                          <Edit3 className="mr-1.5 size-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleDeleteProduct(item.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
