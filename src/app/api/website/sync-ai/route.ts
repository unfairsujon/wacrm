import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { loadEmbeddingsKey } from "@/lib/ai/config";
import { ingestDocument } from "@/lib/ai/knowledge";

const MAX_HTML_BYTES = 1024 * 1024;
const MAX_CONTENT_CHARS = 24000;

function isSafePublicUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.endsWith(".local")
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractReadableText(html: string): string {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const metaDescMatch = html.match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i
  );
  const metaDesc = metaDescMatch ? metaDescMatch[1].trim() : "";

  // Extract JSON-LD product/store structured data if present
  const jsonLdBlocks: string[] = [];
  const ldRegex =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(ldMatch[1]);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item && typeof item === "object" && item.name) {
          const price =
            item.offers?.price ?? item.offers?.[0]?.price ?? undefined;
          const currency =
            item.offers?.priceCurrency ??
            item.offers?.[0]?.priceCurrency ??
            "";
          jsonLdBlocks.push(
            `- ${item.name}${price ? ` (${currency} ${price})` : ""}${item.description ? `: ${String(item.description).slice(0, 180)}` : ""}`
          );
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }

  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

  const parts = [
    title ? `Website Title: ${title}` : "",
    metaDesc ? `Summary: ${metaDesc}` : "",
    jsonLdBlocks.length > 0
      ? `Structured Products:\n${jsonLdBlocks.join("\n")}`
      : "",
    stripped ? `Page Content:\n${stripped}` : "",
  ].filter(Boolean);

  return parts.join("\n\n").slice(0, MAX_CONTENT_CHARS);
}

async function tryFetchStoreProductsJson(baseUrl: URL): Promise<string> {
  try {
    const endpoint = new URL("/products.json?limit=50", baseUrl.origin);
    const res = await fetch(endpoint.toString(), {
      headers: { "User-Agent": "UnfairChart-Bot/1.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return "";
    const json = (await res.json()) as {
      products?: {
        title?: string;
        handle?: string;
        variants?: { title?: string; price?: string }[];
      }[];
    };
    if (!Array.isArray(json.products) || json.products.length === 0) return "";
    const lines = json.products.slice(0, 50).map((p) => {
      const variants = (p.variants ?? [])
        .slice(0, 5)
        .map((v) => `${v.title || "Default"}: ${v.price ?? ""}`)
        .join(", ");
      const url = p.handle ? `${baseUrl.origin}/products/${p.handle}` : "";
      return `- ${p.title ?? "Product"} | ${variants}${url ? ` | ${url}` : ""}`;
    });
    return `Store Product Catalog:\n${lines.join("\n")}`;
  } catch {
    return "";
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");
    const body = (await request.json().catch(() => null)) as {
      externalUrl?: string;
    } | null;

    const rawUrl = body?.externalUrl?.trim() ?? "";
    const targetUrl = isSafePublicUrl(rawUrl);
    if (!targetUrl) {
      return NextResponse.json(
        { error: "Please enter a valid public website URL (https://...)." },
        { status: 400 }
      );
    }

    const res = await fetch(targetUrl.toString(), {
      headers: {
        "User-Agent": "UnfairChart-Bot/1.0",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          error: `Could not fetch website (HTTP ${res.status}). Make sure the site is publicly accessible.`,
        },
        { status: 400 }
      );
    }

    const html = (await res.text()).slice(0, MAX_HTML_BYTES);
    const [pageText, catalogText] = await Promise.all([
      Promise.resolve(extractReadableText(html)),
      tryFetchStoreProductsJson(targetUrl),
    ]);

    const combinedContent = [
      `External Website URL: ${targetUrl.toString()}`,
      catalogText,
      pageText,
    ]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, MAX_CONTENT_CHARS);

    if (!combinedContent.trim()) {
      return NextResponse.json(
        { error: "Could not extract readable content from this website." },
        { status: 400 }
      );
    }

    const admin = supabaseAdmin();
    const docTitle = `Website Sync: ${targetUrl.hostname}`;

    const { data: existingSite } = await admin
      .from("account_websites")
      .select("id, synced_knowledge_doc_id")
      .eq("account_id", ctx.accountId)
      .maybeSingle();

    let docId = existingSite?.synced_knowledge_doc_id as string | null;

    if (docId) {
      const { data: updatedDoc } = await admin
        .from("ai_knowledge_documents")
        .update({
          title: docTitle,
          content: combinedContent,
          updated_at: new Date().toISOString(),
        })
        .eq("id", docId)
        .eq("account_id", ctx.accountId)
        .select("id")
        .maybeSingle();
      if (!updatedDoc) docId = null;
    }

    if (!docId) {
      const { data: insertedDoc, error: insertError } = await admin
        .from("ai_knowledge_documents")
        .insert({
          account_id: ctx.accountId,
          created_by: ctx.userId,
          title: docTitle,
          content: combinedContent,
        })
        .select("id")
        .single();
      if (insertError || !insertedDoc) throw insertError;
      docId = insertedDoc.id;
    }

    const { key: embeddingsApiKey } = await loadEmbeddingsKey(
      ctx.supabase,
      ctx.accountId
    );
    try {
      await ingestDocument(
        admin,
        ctx.accountId,
        { embeddingsApiKey },
        docId!,
        combinedContent
      );
    } catch (err) {
      console.error("[website/sync-ai] ingest warning:", err);
    }

    const nowIso = new Date().toISOString();
    if (existingSite) {
      await admin
        .from("account_websites")
        .update({
          external_url: targetUrl.toString(),
          last_synced_at: nowIso,
          synced_knowledge_doc_id: docId,
          updated_at: nowIso,
        })
        .eq("id", existingSite.id);
    }

    return NextResponse.json({
      success: true,
      docId,
      lastSyncedAt: nowIso,
      extractedChars: combinedContent.length,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
