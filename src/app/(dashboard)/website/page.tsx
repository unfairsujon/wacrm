"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Briefcase,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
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
import { toast } from "sonner";

type Category = "online_business" | "services" | "product_shop";
type AccentColor = "emerald" | "cobalt" | "violet" | "amber" | "rose";

interface WebsiteData {
  id: string;
  slug: string;
  brand_name: string;
  category: Category;
  tagline: string;
  description: string;
  whatsapp_number: string;
  accent_color: AccentColor;
  is_published: boolean;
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
    subtitle: "Auto-syncs your products with 1-click WhatsApp order",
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

  const [brandName, setBrandName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [category, setCategory] = useState<Category>("online_business");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [accentColor, setAccentColor] = useState<AccentColor>("emerald");
  const [isPublished, setIsPublished] = useState(true);

  const loadWebsite = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/website");
      if (!res.ok) throw new Error("Failed to load website settings");
      const data = await res.json();
      setIsSubscriptionActive(Boolean(data.isSubscriptionActive));
      setBillingStatus(data.billingStatus ?? "expired");
      if (data.website) {
        const w: WebsiteData = data.website;
        setWebsite(w);
        setBrandName(w.brand_name);
        setSlug(w.slug);
        setSlugEdited(true);
        setCategory(w.category);
        setTagline(w.tagline ?? "");
        setDescription(w.description ?? "");
        setWhatsappNumber(w.whatsapp_number ?? "");
        setAccentColor(w.accent_color ?? "emerald");
        setIsPublished(w.is_published);
      } else {
        setWebsite(null);
        const initialName = data.accountName || "";
        setBrandName(initialName);
        setSlug(toSlug(initialName));
        setSlugEdited(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load website");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWebsite();
  }, [loadWebsite]);

  const handleBrandChange = (value: string) => {
    setBrandName(value);
    if (!slugEdited && !website) {
      setSlug(toSlug(value));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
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
          tagline,
          description,
          whatsappNumber,
          accentColor,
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

  const handleDelete = async () => {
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
      await loadWebsite();
    } finally {
      setDeleting(false);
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
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Globe className="size-6 text-primary" />
            1-Click Brand Website
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Launch 1 instant website for your brand on{" "}
            <span className="font-mono text-foreground">sms.unfairsujon.shop</span>.
            Public visibility stays active while your subscription is active.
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
          public website will automatically stay offline until your subscription
          is renewed.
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

      <form onSubmit={handleSubmit}>
        <Card>
          <CardHeader>
            <CardTitle>
              {website ? "Customize your website" : "Create your website in 1 click"}
            </CardTitle>
            <CardDescription>
              Each account can publish 1 dedicated brand website.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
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
                <Label htmlFor="whatsappNumber">WhatsApp order/support number</Label>
                <Input
                  id="whatsappNumber"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="+8801XXXXXXXXX"
                />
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
              <Label htmlFor="tagline">Short tagline</Label>
              <Input
                id="tagline"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Fast delivery & 24/7 WhatsApp support"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="description">About your business (optional)</Label>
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
                  onClick={handleDelete}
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
    </div>
  );
}
