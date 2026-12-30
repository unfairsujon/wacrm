"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { CheckCircle2, Clock, Copy, LifeBuoy, ShieldAlert } from "lucide-react";
import {
  TELEGRAM_SUPPORT_URL,
  type BillingPlanId,
  type PaymentMethod,
} from "@/lib/billing/plans";
import { fetchWithRetry } from "@/lib/http/fetch-with-retry";

interface CatalogPlan {
  id: string;
  slug: string;
  name: string;
  priceBdt: number;
  messageLimit: number;
  whatsappNumberLimit: number;
  days: number;
  features: string[];
}

interface CatalogResponse {
  plans: CatalogPlan[];
  paymentReceiveNumber: string;
  paymentMethods: PaymentMethod[];
  currency: "BDT" | "USD" | "OTHER";
}

interface StatusResponse {
  status: "trial" | "active" | "pending_review" | "expired";
  isLocked: boolean;
  trialEndsAt: string;
  subscriptionActiveUntil: string | null;
  latestSubmission: {
    id: string;
    plan: BillingPlanId;
    amount_bdt: number;
    method: PaymentMethod;
    status: "pending" | "approved" | "rejected";
    created_at: string;
    admin_note: string | null;
  } | null;
}

function daysLeft(iso: string): number {
  const ms = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
}

export default function BillingPage() {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [planId, setPlanId] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("bkash");
  const [senderNumber, setSenderNumber] = useState("");
  const [trxId, setTrxId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [res, catalogRes] = await Promise.all([
        fetchWithRetry("/api/billing/status"),
        fetchWithRetry("/api/billing/catalog"),
      ]);
      if (res.ok) setData(await res.json());
      else setLoadError("Subscription details could not be loaded.");
      if (catalogRes.ok) {
        const nextCatalog = await catalogRes.json() as CatalogResponse;
        setCatalog(nextCatalog);
        setPlanId((current) =>
          current && nextCatalog.plans.some((plan) => plan.id === current)
            ? current
            : nextCatalog.plans[0]?.id ?? "",
        );
        setMethod((current) =>
          nextCatalog.paymentMethods.includes(current)
            ? current
            : nextCatalog.paymentMethods[0] ?? "bkash",
        );
      } else {
        setLoadError("Subscription details could not be loaded.");
      }
    } catch {
      setLoadError("Subscription details could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(catalog?.paymentReceiveNumber ?? "").catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!senderNumber.trim() || !trxId.trim()) {
      setFormError("Please fill in your number and the transaction ID.");
      return;
    }
    if (!planId) {
      setFormError("Please choose a package.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/billing/submit-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, method, senderNumber, trxId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body?.error ?? "Something went wrong. Please try again.");
        return;
      }
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-4 py-6 text-center">
            <ShieldAlert className="h-8 w-8 text-destructive" />
            <p className="text-sm text-foreground">{loadError}</p>
            <Button type="button" onClick={() => void load()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const selectedPlan = catalog?.plans.find((p) => p.id === planId) ?? catalog?.plans[0];

  return (
    <div className="flex min-h-screen items-start justify-center bg-background px-4 py-10">
      <div className="flex w-full max-w-lg flex-col gap-4">
        {/* Status banner */}
        {data?.status === "trial" && (
          <Card className="border-border bg-card">
            <CardContent className="flex items-center gap-3 py-4">
              <Clock className="h-5 w-5 shrink-0 text-primary" />
              <p className="text-sm text-foreground">
                Your free trial ends in{" "}
                <span className="font-semibold">
                  {daysLeft(data.trialEndsAt)} day
                  {daysLeft(data.trialEndsAt) === 1 ? "" : "s"}
                </span>
                . You can pay any time before or after it ends to keep access.
              </p>
            </CardContent>
          </Card>
        )}

        {data?.status === "active" && data.subscriptionActiveUntil && (
          <Card className="border-border bg-card">
            <CardContent className="flex items-center gap-3 py-4">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />
              <div>
                <p className="text-sm font-medium text-foreground">
                  Your plan is active.
                </p>
                <p className="text-xs text-muted-foreground">
                  Access until{" "}
                  {new Date(data.subscriptionActiveUntil).toLocaleDateString()}.
                  You can renew any time — it stacks onto your remaining time.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {data?.status === "pending_review" && (
          <Card className="border-border bg-card">
            <CardContent className="flex items-center gap-3 py-4">
              <Clock className="h-5 w-5 shrink-0 text-amber-500" />
              <p className="text-sm text-foreground">
                We received your payment submission and it&apos;s waiting for
                manual review. This is usually quick — contact support below if
                it&apos;s been a while.
              </p>
            </CardContent>
          </Card>
        )}

        {data?.status === "expired" && (
          <Card className="border-border bg-card">
            <CardContent className="flex items-center gap-3 py-4">
              <ShieldAlert className="h-5 w-5 shrink-0 text-red-500" />
              <p className="text-sm text-foreground">
                Your trial or plan has ended. Pay below to restore access —
                your data is safe and untouched.
              </p>
            </CardContent>
          </Card>
        )}

        {data?.latestSubmission?.status === "rejected" && (
          <Card className="border-red-500/30 bg-red-500/5">
            <CardContent className="py-4">
              <p className="text-sm text-foreground">
                Your last submission was rejected
                {data.latestSubmission.admin_note
                  ? `: "${data.latestSubmission.admin_note}"`
                  : "."}{" "}
                Please double-check the transaction ID and try again below.
              </p>
            </CardContent>
          </Card>
        )}

        {/* Only show the payment form when there isn't already a pending one */}
        {data?.status !== "pending_review" && (
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-foreground">Choose a plan</CardTitle>
              <CardDescription>
                One-time payment via bKash or Nagad. Reviewed and activated by
                hand — usually fast.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                <RadioGroup
                  value={planId}
                  onValueChange={setPlanId}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  {(catalog?.plans ?? []).map((p) => (
                    <Label
                      key={p.id}
                      htmlFor={`plan-${p.id}`}
                      className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 ${
                        planId === p.id
                          ? "border-primary bg-primary/10"
                          : "border-border"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <RadioGroupItem value={p.id} id={`plan-${p.id}`} />
                        <span className="text-sm font-medium text-foreground">
                          {p.name}
                        </span>
                      </div>
                      <span className="text-lg font-semibold text-foreground">
                        ৳{p.priceBdt}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {p.messageLimit.toLocaleString()} messages / {p.days} days
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {p.whatsappNumberLimit} WhatsApp number{p.whatsappNumberLimit === 1 ? "" : "s"}
                      </span>
                      {p.features.length > 0 && (
                        <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
                          {p.features.map((feature) => (
                            <li key={feature}>• {feature}</li>
                          ))}
                        </ul>
                      )}
                    </Label>
                  ))}
                </RadioGroup>

                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <p className="text-xs text-muted-foreground">
                    Send{" "}
                    <span className="font-semibold text-foreground">
                      ৳{selectedPlan?.priceBdt ?? 0}
                    </span>{" "}
                    via bKash or Nagad (Send Money) to:
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-lg font-mono font-semibold text-foreground">
                      {catalog?.paymentReceiveNumber ?? ""}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label="Copy number"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    {copied && (
                      <span className="text-xs text-primary">Copied</span>
                    )}
                  </div>
                </div>

                <RadioGroup
                  value={method}
                  onValueChange={(v) => setMethod(v as PaymentMethod)}
                  className="flex gap-4"
                >
                  {(catalog?.paymentMethods ?? ["bkash", "nagad"]).map((paymentMethod) => (
                    <Label
                      key={paymentMethod}
                      htmlFor={`method-${paymentMethod}`}
                      className="flex cursor-pointer items-center gap-2 text-sm capitalize text-foreground"
                    >
                      <RadioGroupItem value={paymentMethod} id={`method-${paymentMethod}`} />
                      {paymentMethod}
                    </Label>
                  ))}
                </RadioGroup>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="senderNumber" className="text-muted-foreground">
                    The number you sent money FROM
                  </Label>
                  <Input
                    id="senderNumber"
                    value={senderNumber}
                    onChange={(e) => setSenderNumber(e.target.value)}
                    placeholder="01XXXXXXXXX"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="trxId" className="text-muted-foreground">
                    Transaction ID (TrxID)
                  </Label>
                  <Input
                    id="trxId"
                    value={trxId}
                    onChange={(e) => setTrxId(e.target.value)}
                    placeholder="e.g. 9G7H2K3ABC"
                  />
                </div>

                {formError && (
                  <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                    {formError}
                  </div>
                )}

                <Button type="submit" disabled={submitting} className="w-full">
                  {submitting ? "Submitting…" : "I've sent the payment"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <div className="flex items-center justify-center gap-4 text-sm text-muted-foreground">
          <Link href="/dashboard" className="hover:text-foreground">
            Back to dashboard
          </Link>
          <a
            href={TELEGRAM_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 hover:text-foreground"
          >
            <LifeBuoy className="h-4 w-4" />
            Contact support
          </a>
        </div>
      </div>
    </div>
  );
}
