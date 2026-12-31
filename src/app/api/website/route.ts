import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { computeBillingStatus } from "@/lib/billing/status";
import { decrypt } from "@/lib/whatsapp/encryption";
import { verifyPhoneNumber } from "@/lib/whatsapp/meta-api";

const VALID_CATEGORIES = new Set(["online_business", "services", "product_shop"]);
const VALID_ACCENTS = new Set(["emerald", "cobalt", "violet", "amber", "rose"]);
const VALID_LANGUAGES = new Set(["en", "bn"]);
const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;

function normalizeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  if (cleaned.length < 3) return `${cleaned || "brand"}-shop`.slice(0, 50);
  return cleaned;
}

export async function GET() {
  try {
    const ctx = await requireRole("viewer");
    const admin = supabaseAdmin();

    const [{ data: website, error }, { data: account }, { data: waConfigs }] = await Promise.all([
      admin
        .from("account_websites")
        .select("*")
        .eq("account_id", ctx.accountId)
        .maybeSingle(),
      admin
        .from("accounts")
        .select(
          "name, trial_ends_at, subscription_active_until, is_banned, is_paused, message_quota_limit, messages_used_this_period"
        )
        .eq("id", ctx.accountId)
        .maybeSingle(),
      admin
        .from("whatsapp_config")
        .select("id, phone_number_id, access_token, display_phone_number")
        .eq("account_id", ctx.accountId)
        .order("created_at", { ascending: true }),
    ]);

    if (error) throw error;

    let connectedWhatsappNumber =
      (waConfigs ?? []).find((c) => c.display_phone_number?.trim())
        ?.display_phone_number?.trim() ?? "";

    if (!connectedWhatsappNumber && waConfigs && waConfigs.length > 0) {
      const first = waConfigs[0];
      if (first.phone_number_id && first.access_token) {
        try {
          const info = await verifyPhoneNumber({
            phoneNumberId: first.phone_number_id,
            accessToken: decrypt(first.access_token),
          });
          if (info.display_phone_number) {
            connectedWhatsappNumber = info.display_phone_number.trim();
            await admin
              .from("whatsapp_config")
              .update({ display_phone_number: connectedWhatsappNumber })
              .eq("id", first.id);
          }
        } catch {
          // Ignore Meta API errors here
        }
      }
    }

    const billing = account
      ? computeBillingStatus({ account, hasPendingSubmission: false })
      : null;
    const isSubscriptionActive =
      billing?.status === "active" || billing?.status === "trial";

    return NextResponse.json({
      website: website ?? null,
      isSubscriptionActive,
      billingStatus: billing?.status ?? "expired",
      accountName: account?.name ?? "",
      connectedWhatsappNumber,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

function sanitizeOptionalUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return "";
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return "";
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const body = await request.json();

    const brandName =
      typeof body.brandName === "string" ? body.brandName.trim() : "";
    if (!brandName) {
      return NextResponse.json(
        { error: "Brand name is required." },
        { status: 400 }
      );
    }

    const category =
      typeof body.category === "string" && VALID_CATEGORIES.has(body.category)
        ? body.category
        : "online_business";
    const accentColor =
      typeof body.accentColor === "string" && VALID_ACCENTS.has(body.accentColor)
        ? body.accentColor
        : "emerald";
    const language =
      typeof body.language === "string" && VALID_LANGUAGES.has(body.language)
        ? body.language
        : "en";
    const slugSource =
      typeof body.slug === "string" && body.slug.trim()
        ? body.slug
        : brandName;
    const slug = normalizeSlug(slugSource);
    if (!SLUG_REGEX.test(slug)) {
      return NextResponse.json(
        {
          error:
            "Website URL name must be 3-50 characters using lowercase letters, numbers, and hyphens.",
        },
        { status: 400 }
      );
    }

    const tagline =
      typeof body.tagline === "string" ? body.tagline.trim().slice(0, 160) : "";
    const description =
      typeof body.description === "string"
        ? body.description.trim().slice(0, 1000)
        : "";
    const whatsappNumber =
      typeof body.whatsappNumber === "string"
        ? body.whatsappNumber.replace(/[^\d+]/g, "").slice(0, 24)
        : "";
    const heroTitle =
      typeof body.heroTitle === "string" ? body.heroTitle.trim().slice(0, 120) : "";
    const heroCtaText =
      typeof body.heroCtaText === "string" ? body.heroCtaText.trim().slice(0, 50) : "";
    const announcement =
      typeof body.announcement === "string" ? body.announcement.trim().slice(0, 160) : "";
    const logoUrl = sanitizeOptionalUrl(body.logoUrl);
    const bannerUrl = sanitizeOptionalUrl(body.bannerUrl);
    const contactEmail =
      typeof body.contactEmail === "string" ? body.contactEmail.trim().slice(0, 120) : "";
    const address =
      typeof body.address === "string" ? body.address.trim().slice(0, 200) : "";
    const externalUrl = sanitizeOptionalUrl(body.externalUrl);
    const redirectEnabled =
      typeof body.redirectEnabled === "boolean" ? body.redirectEnabled : false;

    const admin = supabaseAdmin();

    const { data: existing } = await admin
      .from("account_websites")
      .select("id")
      .eq("account_id", ctx.accountId)
      .maybeSingle();

    if (existing) {
      return NextResponse.json(
        { error: "Only 1 website is allowed per account." },
        { status: 409 }
      );
    }

    const { data: created, error } = await admin
      .from("account_websites")
      .insert({
        account_id: ctx.accountId,
        slug,
        brand_name: brandName.slice(0, 80),
        category,
        tagline,
        description,
        whatsapp_number: whatsappNumber,
        accent_color: accentColor,
        language,
        hero_title: heroTitle,
        hero_cta_text: heroCtaText,
        announcement,
        logo_url: logoUrl,
        banner_url: bannerUrl,
        contact_email: contactEmail,
        address,
        external_url: externalUrl,
        redirect_enabled: redirectEnabled,
        is_published: true,
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "This website URL name is already taken. Try another name." },
          { status: 409 }
        );
      }
      throw error;
    }

    return NextResponse.json({ website: created }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const body = await request.json();
    const admin = supabaseAdmin();

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body.brandName === "string" && body.brandName.trim()) {
      updates.brand_name = body.brandName.trim().slice(0, 80);
    }
    if (typeof body.category === "string" && VALID_CATEGORIES.has(body.category)) {
      updates.category = body.category;
    }
    if (typeof body.accentColor === "string" && VALID_ACCENTS.has(body.accentColor)) {
      updates.accent_color = body.accentColor;
    }
    if (typeof body.language === "string" && VALID_LANGUAGES.has(body.language)) {
      updates.language = body.language;
    }
    if (typeof body.slug === "string" && body.slug.trim()) {
      const slug = normalizeSlug(body.slug);
      if (!SLUG_REGEX.test(slug)) {
        return NextResponse.json(
          {
            error:
              "Website URL name must be 3-50 characters using lowercase letters, numbers, and hyphens.",
          },
          { status: 400 }
        );
      }
      updates.slug = slug;
    }
    if (typeof body.tagline === "string") {
      updates.tagline = body.tagline.trim().slice(0, 160);
    }
    if (typeof body.description === "string") {
      updates.description = body.description.trim().slice(0, 1000);
    }
    if (typeof body.whatsappNumber === "string") {
      updates.whatsapp_number = body.whatsappNumber.replace(/[^\d+]/g, "").slice(0, 24);
    }
    if (typeof body.heroTitle === "string") {
      updates.hero_title = body.heroTitle.trim().slice(0, 120);
    }
    if (typeof body.heroCtaText === "string") {
      updates.hero_cta_text = body.heroCtaText.trim().slice(0, 50);
    }
    if (typeof body.announcement === "string") {
      updates.announcement = body.announcement.trim().slice(0, 160);
    }
    if ("logoUrl" in body) {
      updates.logo_url = sanitizeOptionalUrl(body.logoUrl);
    }
    if ("bannerUrl" in body) {
      updates.banner_url = sanitizeOptionalUrl(body.bannerUrl);
    }
    if (typeof body.contactEmail === "string") {
      updates.contact_email = body.contactEmail.trim().slice(0, 120);
    }
    if (typeof body.address === "string") {
      updates.address = body.address.trim().slice(0, 200);
    }
    if ("externalUrl" in body) {
      updates.external_url = sanitizeOptionalUrl(body.externalUrl);
    }
    if (typeof body.redirectEnabled === "boolean") {
      updates.redirect_enabled = body.redirectEnabled;
    }
    if (typeof body.isPublished === "boolean") {
      updates.is_published = body.isPublished;
    }

    const { data: updated, error } = await admin
      .from("account_websites")
      .update(updates)
      .eq("account_id", ctx.accountId)
      .select("*")
      .maybeSingle();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "This website URL name is already taken. Try another name." },
          { status: 409 }
        );
      }
      throw error;
    }

    if (!updated) {
      return NextResponse.json({ error: "Website not found." }, { status: 404 });
    }

    return NextResponse.json({ website: updated });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole("admin");
    const admin = supabaseAdmin();
    const { error } = await admin
      .from("account_websites")
      .delete()
      .eq("account_id", ctx.accountId);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
