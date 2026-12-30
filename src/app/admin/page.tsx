"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  Clock3,
  CreditCard,
  Eye,
  FileClock,
  LayoutDashboard,
  Pause,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserCog,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

interface AccountRow {
  id: string;
  name: string;
  owner_email: string | null;
  owner_name: string | null;
  whatsapp_phone: string | null;
  whatsapp_number_count: number;
  whatsapp_status: string;
  trial_ends_at: string;
  subscription_active_until: string | null;
  is_banned: boolean;
  is_paused: boolean;
  archived_at: string | null;
  message_quota_limit: number;
  messages_used_this_period: number;
  current_plan_name: string | null;
  billing_status: "active" | "trial" | "pending_review" | "expired" | "banned" | "paused" | "quota_exceeded";
  billing_valid_until: string;
  created_at: string;
}

interface StaffRow {
  user_id: string;
  role: "admin" | "support" | "finance" | "viewer";
  created_at: string;
}

interface PlanRow {
  id: string;
  slug: string;
  name: string;
  price_bdt: number;
  message_limit: number;
  whatsapp_number_limit: number;
  days: number;
  features: string[];
  is_active: boolean;
}

interface PaymentRow {
  id: string;
  status: string;
  method: string;
  plan: string;
  amount_bdt: number;
  sender_number: string;
  trx_id: string;
  accounts: { name: string } | null;
}

interface AuditRow {
  id: string;
  action: string;
  actor_email: string | null;
  actor_role: string | null;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
}

const FEATURE_OPTIONS = [
  ["shared_inbox", "Shared inbox"],
  ["contacts", "Contacts and tags"],
  ["pipelines", "Sales pipelines"],
  ["broadcasts", "Broadcast campaigns"],
  ["automations", "Automations"],
  ["flows", "No-code flows"],
  ["ai", "AI replies"],
  ["analytics", "Advanced reports"],
  ["api", "Public API"],
  ["team", "Team management"],
  ["integrations", "Custom integrations"],
  ["priority_support", "Priority support"],
] as const;

export default function AdminDashboardPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [overview, setOverview] = useState<Record<string, number> | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [billingSettings, setBillingSettings] = useState<{
    payment_receive_number?: string;
    payment_methods?: string;
    currency?: string;
  }>({});
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<AccountRow | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AccountRow | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [impersonateTarget, setImpersonateTarget] = useState<AccountRow | null>(null);
  const [impersonateReason, setImpersonateReason] = useState("");
  const [planTarget, setPlanTarget] = useState<PlanRow | null>(null);
  const [planDraft, setPlanDraft] = useState<{
    name: string;
    price: string;
    messageLimit: string;
    whatsappNumberLimit: string;
    days: string;
    features: string;
  } | null>(null);
  const [paymentSettingsOpen, setPaymentSettingsOpen] = useState(false);
  const [paymentNumberDraft, setPaymentNumberDraft] = useState("");
  const [paymentCurrencyDraft, setPaymentCurrencyDraft] = useState("BDT");
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState("viewer");
  const [removeStaffTarget, setRemoveStaffTarget] = useState<string | null>(null);
  const [assignPlanTarget, setAssignPlanTarget] = useState<AccountRow | null>(null);
  const [assignPlanId, setAssignPlanId] = useState("");
  const [featureOverrides, setFeatureOverrides] = useState<Record<string, boolean>>({});
  const [editSubscriptionTarget, setEditSubscriptionTarget] = useState<AccountRow | null>(null);
  const [newExpiryDate, setNewExpiryDate] = useState("");
  const [newMessageLimit, setNewMessageLimit] = useState("");

  const openEditSubscription = (account: AccountRow) => {
    setEditSubscriptionTarget(account);
    const rawDate = account.subscription_active_until ?? account.billing_valid_until;
    setNewExpiryDate(rawDate ? rawDate.slice(0, 10) : "");
    setNewMessageLimit(String(account.message_quota_limit ?? 0));
  };

  const updateSubscription = async () => {
    if (!editSubscriptionTarget) return;
    const parsedLimit = Number(newMessageLimit);
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: editSubscriptionTarget.id,
        action: "update_subscription",
        expiryDate: newExpiryDate || undefined,
        messageLimit: Number.isFinite(parsedLimit) && parsedLimit >= 0 ? parsedLimit : undefined,
      }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not update subscription");
      return;
    }
    setEditSubscriptionTarget(null);
    await fetchAll();
  };

  const fetchAll = useCallback(async () => {
    setError("");
    setIsRefreshing(true);
    try {
      const [overviewRes, usersRes, staffRes, plansRes, paymentsRes, auditRes, billingSettingsRes] = await Promise.all([
        fetch("/api/admin/overview"),
        fetch("/api/admin/users"),
        fetch("/api/admin/staff"),
        fetch("/api/admin/plans"),
        fetch("/api/platform-admin/payments?status=all"),
        fetch("/api/admin/audit?limit=100"),
        fetch("/api/admin/billing-settings"),
      ]);
      const [overviewBody, usersBody, staffBody, plansBody, paymentsBody, auditBody, billingSettingsBody] =
        await Promise.all([
          overviewRes.json(),
          usersRes.json(),
          staffRes.json(),
          plansRes.json(),
          paymentsRes.json(),
          auditRes.json(),
          billingSettingsRes.json(),
        ]);
      const responses = [overviewRes, usersRes, staffRes, plansRes, paymentsRes, auditRes, billingSettingsRes];
      const failed = responses.findIndex((response) => !response.ok);
      if (failed >= 0) {
        setError(([
          overviewBody, usersBody, staffBody, plansBody, paymentsBody, auditBody,
          billingSettingsBody,
        ][failed] as { error?: string }).error || "Admin request failed");
        return;
      }
      setOverview((overviewBody as { overview: Record<string, number> }).overview);
      setAccounts((usersBody as { users: AccountRow[] }).users ?? []);
      setStaff((staffBody as { staff: StaffRow[] }).staff ?? []);
      setPlans((plansBody as { plans: PlanRow[] }).plans ?? []);
      setPayments((paymentsBody as { payments: PaymentRow[] }).payments ?? []);
      setAudit((auditBody as { audit: AuditRow[] }).audit ?? []);
      setBillingSettings((billingSettingsBody as { settings: typeof billingSettings }).settings ?? {});
      setLastUpdated(new Date());
    } catch {
      setError("Failed to load the admin dashboard.");
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchAll(), 0);
    return () => window.clearTimeout(timer);
  }, [fetchAll]);

  const accountAction = async (
    accountId: string,
    action: "update_status" | "archive_account" | "delete_account",
    extra: Record<string, unknown> = {},
  ) => {
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId, action, ...extra }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Action failed");
      return;
    }
    await fetchAll();
  };

  const archiveAccount = async (account: AccountRow) => {
    setArchiveTarget(account);
    setArchiveReason("");
  };

  const deleteAccount = async (account: AccountRow) => {
    setDeleteTarget(account);
    setDeleteConfirmation("");
  };

  const impersonate = async (account: AccountRow) => {
    setImpersonateTarget(account);
    setImpersonateReason("");
  };

  const confirmImpersonate = async () => {
    if (!impersonateTarget || !impersonateReason.trim()) return;
    const response = await fetch("/api/admin/impersonate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: impersonateTarget.id, reason: impersonateReason }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "Could not start impersonation");
      return;
    }
    setImpersonateTarget(null);
    setImpersonateReason("");
    window.open(body.actionLink, "_blank", "noopener,noreferrer");
  };

  const addStaff = async () => {
    setStaffEmail("");
    setStaffRole("viewer");
    setStaffModalOpen(true);
  };

  const confirmAddStaff = async () => {
    if (!staffEmail.trim()) return;
    const response = await fetch("/api/admin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: staffEmail.trim(), role: staffRole }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not add staff");
      return;
    }
    setStaffModalOpen(false);
    setStaffEmail("");
    await fetchAll();
  };

  const removeStaff = async (userId: string) => {
    setRemoveStaffTarget(userId);
  };

  const confirmRemoveStaff = async () => {
    if (!removeStaffTarget) return;
    await fetch("/api/admin/staff", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: removeStaffTarget }),
    });
    setRemoveStaffTarget(null);
    await fetchAll();
  };

  const openAssignPlan = (account: AccountRow) => {
    setAssignPlanTarget(account);
    setAssignPlanId(plans.find((plan) => plan.name === account.current_plan_name)?.id ?? plans[0]?.id ?? "");
    setFeatureOverrides({});
  };

  const confirmAssignPlan = async () => {
    if (!assignPlanTarget || !assignPlanId) return;
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: assignPlanTarget.id,
        action: "assign_plan",
        planId: assignPlanId,
        featureOverrides,
      }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not assign package");
      return;
    }
    setAssignPlanTarget(null);
    setAssignPlanId("");
    setFeatureOverrides({});
    await fetchAll();
  };


  const editPlan = async (plan: PlanRow) => {
    setPlanTarget(plan);
    setPlanDraft({
      name: plan.name,
      price: String(plan.price_bdt),
      messageLimit: String(plan.message_limit),
      whatsappNumberLimit: String(plan.whatsapp_number_limit),
      days: String(plan.days),
      features: (plan.features ?? []).join("\n"),
    });
  };

  const savePlan = async () => {
    if (!planTarget || !planDraft) return;
    const featureKeys = FEATURE_OPTIONS
      .filter(([, label]) =>
        planDraft.features
          .split("\n")
          .some((feature) => feature.trim().toLowerCase() === label.toLowerCase()),
      )
      .map(([key]) => key);
    const response = await fetch("/api/admin/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: planTarget.id,
        slug: planTarget.slug,
        name: planDraft.name.trim(),
        price_bdt: Number(planDraft.price),
        message_limit: Number(planDraft.messageLimit),
        whatsapp_number_limit: Number(planDraft.whatsappNumberLimit),
        days: Number(planDraft.days),
        features: planDraft.features.split("\n").map((item) => item.trim()).filter(Boolean),
        feature_keys: featureKeys,
        is_active: planTarget.is_active,
      }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not update package");
      return;
    }
    setPlanTarget(null);
    setPlanDraft(null);
    await fetchAll();
  };

  const saveBillingSettings = async () => {
    setPaymentNumberDraft(billingSettings.payment_receive_number ?? "");
    setPaymentCurrencyDraft(billingSettings.currency ?? "BDT");
    setPaymentSettingsOpen(true);
  };

  const confirmBillingSettings = async () => {
    const response = await fetch("/api/admin/billing-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentReceiveNumber: paymentNumberDraft.trim(),
        paymentMethods: ["bkash", "nagad"],
        currency: paymentCurrencyDraft.trim().toUpperCase(),
      }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not save billing settings");
      return;
    }
    setPaymentSettingsOpen(false);
    await fetchAll();
  };

  const paymentAction = async (id: string, action: "approve" | "reject") => {
    const response = await fetch(`/api/platform-admin/payments/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Payment action failed");
      return;
    }
    await fetchAll();
  };

  const metricCards = [
    {
      label: "Total accounts",
      value: overview?.totalAccounts ?? null,
      note: "Customer workspaces",
      icon: Users,
      iconStyle: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
      accent: "from-sky-500/80 to-cyan-400/70",
    },
    {
      label: "Active accounts",
      value: overview?.activeAccounts ?? null,
      note: "Ready to use the platform",
      icon: Activity,
      iconStyle: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      accent: "from-emerald-500/80 to-teal-400/70",
    },
    {
      label: "Pending payments",
      value: overview?.pendingPayments ?? null,
      note: "Awaiting review",
      icon: CreditCard,
      iconStyle: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      accent: "from-amber-500/80 to-orange-400/70",
    },
    {
      label: "Near message limit",
      value: overview?.atSoftUsageLimit ?? null,
      note: "Accounts at 80%+ of quota",
      icon: AlertTriangle,
      iconStyle: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
      accent: "from-rose-500/80 to-pink-400/70",
    },
  ] as const;
  const activePercent = overview?.totalAccounts
    ? Math.round((overview.activeAccounts / overview.totalAccounts) * 100)
    : 0;
  const attentionItems = [
    {
      label: "Payments awaiting review",
      value: overview?.pendingPayments ?? null,
      icon: CreditCard,
    },
    {
      label: "Trials ending within 7 days",
      value: overview?.expiringTrials ?? null,
      icon: Clock3,
    },
    {
      label: "Accounts near message limit",
      value: overview?.atSoftUsageLimit ?? null,
      icon: AlertTriangle,
    },
  ] as const;
  const attentionCount = attentionItems.reduce(
    (total, item) => total + (item.value ?? 0),
    0,
  );
  const adminTabs = [
    { value: "overview", label: "Overview", icon: LayoutDashboard },
    { value: "customers", label: "Customers", icon: Users },
    { value: "staff", label: "Staff", icon: UserCog },
    { value: "payments", label: "Payments", icon: CreditCard },
    { value: "plans", label: "Plans", icon: Building2 },
    { value: "audit", label: "Audit log", icon: FileClock },
  ] as const;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-6">
      <section className="relative isolate overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 px-5 py-6 text-white shadow-xl md:px-8 md:py-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-32 -z-10 size-80 rounded-full bg-blue-500/15 blur-3xl" />
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/10 shadow-inner">
              <ShieldCheck className="size-6 text-sky-300" />
            </div>
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold tracking-[0.18em] text-sky-200/80 uppercase">
                  Platform control center
                </p>
                <Badge variant="outline" className="border-white/15 bg-white/5 text-slate-200">
                  <Shield className="mr-1 size-3" />
                  Owner controlled
                </Badge>
              </div>
              <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
                Super Admin
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300 md:text-base">
                A clear view of platform activity, customer accounts, billing and operations.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void fetchAll()}
              disabled={isRefreshing}
              className="border border-white/10 bg-white/10 text-white hover:bg-white/15 hover:text-white"
            >
              <RefreshCw className={`mr-2 size-4 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh data
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/")}
              className="text-slate-200 hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="mr-2 size-4" />
              Public site
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/dashboard")}
              className="text-slate-200 hover:bg-white/10 hover:text-white"
            >
              <LayoutDashboard className="mr-2 size-4" />
              CRM dashboard
            </Button>
          </div>
        </div>
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4 text-xs text-slate-300">
          <span>Platform operations · customer health · billing oversight</span>
          <span className="inline-flex items-center gap-2">
            <span className={`size-2 rounded-full ${isRefreshing ? "animate-pulse bg-amber-300" : "bg-emerald-400"}`} />
            {isRefreshing
              ? "Syncing dashboard data…"
              : lastUpdated
                ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                : "Preparing dashboard"}
          </span>
        </div>
      </section>

      {error && <div role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">{error}</div>}

      <Tabs defaultValue="overview" orientation="vertical" className="flex w-full flex-col gap-6 lg:flex-row lg:items-start">
        <TabsList className="flex h-auto w-full flex-row flex-wrap gap-1.5 rounded-xl border border-border/70 bg-card p-2 lg:sticky lg:top-6 lg:w-56 lg:shrink-0 lg:flex-col lg:items-stretch">
          {adminTabs.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              className="min-w-0 justify-start gap-2.5 rounded-lg px-3 py-2.5 text-left"
            >
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        <div className="min-w-0 flex-1">
        <TabsContent value="overview" className="uc-page-enter mt-0 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {metricCards.map(({ label, value, note, icon: Icon, iconStyle, accent }) => (
              <Card key={label} className="uc-card-interactive group relative overflow-hidden border-border/70 shadow-sm transition-all duration-200 hover:shadow-lg">
                <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${accent}`} />
                <CardContent className="flex items-start justify-between gap-4 p-5 pt-6">
                  <div className="min-w-0">
                    <CardDescription className="font-medium">{label}</CardDescription>
                    <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
                      {value === null ? "—" : value.toLocaleString()}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{note}</p>
                  </div>
                  <div className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${iconStyle}`}>
                    <Icon className="size-5" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
            <Card className="border-border/70 shadow-sm">
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                <div>
                  <CardTitle className="text-base">Account activity</CardTitle>
                  <CardDescription className="mt-1">Current customer account status at a glance.</CardDescription>
                </div>
                <Badge variant="secondary">
                  {overview ? `${activePercent}% active` : "Loading"}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid grid-cols-3 gap-3">
                  {([
                    ["Active", overview?.activeAccounts, "text-emerald-600 dark:text-emerald-400"],
                    ["Paused", overview?.pausedAccounts, "text-amber-600 dark:text-amber-400"],
                    ["Banned", overview?.bannedAccounts, "text-rose-600 dark:text-rose-400"],
                  ] as const).map(([label, value, tone]) => (
                    <div key={label} className="rounded-xl border border-border/70 bg-muted/30 p-3">
                      <p className="text-xs text-muted-foreground">{label}</p>
                      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>
                        {value === undefined ? "—" : value.toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span>Active accounts</span>
                    <span>
                      {overview
                        ? `${overview.activeAccounts.toLocaleString()} of ${overview.totalAccounts.toLocaleString()}`
                        : "Loading account totals"}
                    </span>
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-label="Active accounts"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={overview ? activePercent : 0}
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-[width] duration-500"
                      style={{ width: `${overview ? activePercent : 0}%` }}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/70 shadow-sm">
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                <div>
                  <CardTitle className="text-base">Needs attention</CardTitle>
                  <CardDescription className="mt-1">Items that may need an administrator’s review.</CardDescription>
                </div>
                {overview && (
                  <Badge variant={attentionCount > 0 ? "outline" : "secondary"}>
                    {attentionCount > 0 ? `${attentionCount} to review` : "All clear"}
                  </Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-1">
                {attentionItems.map(({ label, value, icon: Icon }) => (
                  <div key={label} className="flex items-center justify-between gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-muted/50">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${value && value > 0 ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-muted text-muted-foreground"}`}>
                        <Icon className="size-4" />
                      </span>
                      <span className="truncate text-sm">{label}</span>
                    </div>
                    <span className="font-semibold tabular-nums">{value === null ? "—" : value.toLocaleString()}</span>
                  </div>
                ))}
                {overview && attentionCount === 0 && (
                  <p className="flex items-center gap-2 px-2 pt-2 text-xs text-muted-foreground">
                    <CheckCircle2 className="size-4 text-emerald-500" />
                    No pending payments, expiring trials or usage alerts.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="customers" className="uc-page-enter space-y-4 pt-4">
          <Card>
            <CardHeader><CardTitle>Customer accounts</CardTitle><CardDescription>Pause, archive, impersonate or permanently delete with owner approval.</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center">
                <Input
                  value={customerSearch}
                  onChange={(event) => setCustomerSearch(event.target.value)}
                  placeholder="Search by account name, email, or WhatsApp phone"
                  className="sm:max-w-md"
                />
                <Badge variant="outline">{accounts.length} accounts</Badge>
              </div>
              {accounts
                .filter((account) => {
                  const query = customerSearch.trim().toLowerCase();
                  if (!query) return true;
                  return [
                    account.name,
                    account.owner_email,
                    account.owner_name,
                    account.whatsapp_phone,
                  ].some((value) => value?.toLowerCase().includes(query));
                })
                .map((account) => {
                const messagesUsed = Math.max(0, account.messages_used_this_period ?? 0);
                const messageLimit = Math.max(0, account.message_quota_limit ?? 0);
                const messagesRemaining = Math.max(0, messageLimit - messagesUsed);
                const usage = account.message_quota_limit > 0
                  ? Math.round(messagesUsed / messageLimit * 100)
                  : 0;
                const planStatusLabels: Record<AccountRow["billing_status"], string> = {
                  active: "Active",
                  trial: "Trial",
                  pending_review: "Payment pending review",
                  expired: "Expired",
                  banned: "Banned",
                  paused: "Paused",
                  quota_exceeded: "Message limit reached",
                };
                const validUntilLabel = account.billing_status === "active"
                  ? "Subscription ends"
                  : account.billing_status === "trial"
                    ? "Trial ends"
                    : "Access ended";
                return (
                  <div key={account.id} className="grid gap-3 rounded-lg border border-border p-4 lg:grid-cols-[1fr_180px_180px_auto] lg:items-center">
                    <div>
                      <p className="font-semibold text-foreground">{account.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {account.current_plan_name ?? "No plan"} · {messagesUsed.toLocaleString()} used / {messageLimit.toLocaleString()} messages · {messagesRemaining.toLocaleString()} remaining ({usage}%)
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {account.owner_email ?? "No owner email"}
                        {account.whatsapp_phone
                          ? ` · WhatsApp ${account.whatsapp_phone}${account.whatsapp_number_count > 1 ? ` +${account.whatsapp_number_count - 1} more` : ""}`
                          : " · WhatsApp not connected"}
                      </p>
                    </div>
                    <div>
                      {account.archived_at ? <Badge variant="secondary">Archived</Badge>
                        : account.is_banned ? <Badge variant="destructive">Banned</Badge>
                        : account.is_paused ? <Badge variant="outline">Paused</Badge>
                        : <Badge>Active</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      <p>Plan {planStatusLabels[account.billing_status]}</p>
                      <p>{validUntilLabel} {new Date(account.billing_valid_until).toLocaleDateString()}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => impersonate(account)}><Eye className="mr-1 size-3" />Open</Button>
                      <Button size="sm" variant="outline" onClick={() => openAssignPlan(account)}>Assign plan</Button>
                      <Button size="sm" variant="outline" onClick={() => openEditSubscription(account)}>Edit subscription</Button>
                      <Button size="sm" variant="outline" onClick={() => accountAction(account.id, "update_status", { is_banned: account.is_banned, is_paused: !account.is_paused, message_quota_limit: account.message_quota_limit })}><Pause className="mr-1 size-3" />{account.is_paused ? "Resume" : "Pause"}</Button>
                      <Button
                        size="sm"
                        variant={account.is_banned ? "outline" : "destructive"}
                        onClick={() => accountAction(account.id, "update_status", {
                          is_banned: !account.is_banned,
                          is_paused: account.is_paused,
                          message_quota_limit: account.message_quota_limit,
                        })}
                      >
                        <Ban className="mr-1 size-3" />
                        {account.is_banned ? "Unban" : "Ban"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => archiveAccount(account)}><Building2 className="mr-1 size-3" />Archive</Button>
                      <Button size="sm" variant="destructive" onClick={() => deleteAccount(account)}><Trash2 className="mr-1 size-3" />Delete</Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="staff" className="uc-page-enter space-y-4 pt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div><CardTitle>Platform staff</CardTitle><CardDescription>Owner cannot be demoted or removed.</CardDescription></div>
              <Button onClick={addStaff}><UserCog className="mr-2 size-4" />Add staff</Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {staff.map((member) => (
                <div key={member.user_id} className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div><p className="font-mono text-sm">{member.user_id}</p><Badge variant="outline">{member.role}</Badge></div>
                  <Button size="sm" variant="destructive" onClick={() => removeStaff(member.user_id)}>Remove role</Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="uc-page-enter pt-4">
          <Card><CardHeader><CardTitle>Payment queue</CardTitle></CardHeader><CardContent className="space-y-3">
            {payments.map((payment) => (
              <div key={payment.id} className="flex flex-col gap-3 rounded-lg border border-border p-4 lg:flex-row lg:items-center lg:justify-between">
                <div><p className="font-semibold">{payment.accounts?.name ?? "Unknown account"} <Badge variant="outline">{payment.status}</Badge></p><p className="text-sm text-muted-foreground">{payment.plan} · ৳{payment.amount_bdt} · {payment.method} · {payment.trx_id}</p></div>
                {payment.status === "pending" && <div className="flex gap-2"><Button size="sm" onClick={() => paymentAction(payment.id, "approve")}>Approve</Button><Button size="sm" variant="destructive" onClick={() => paymentAction(payment.id, "reject")}>Reject</Button></div>}
              </div>
            ))}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="plans" className="grid gap-4 pt-4 md:grid-cols-2">
          <Card><CardHeader><CardTitle>Subscription packages</CardTitle><CardDescription>Basic, Standard, Premium and Ultra can be fully configured.</CardDescription></CardHeader><CardContent className="space-y-3">
            {plans.map((plan) => (
              <div key={plan.id} className="rounded-lg border border-border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{plan.name}</p>
                    <p className="text-xs text-muted-foreground">৳{plan.price_bdt} · {plan.message_limit.toLocaleString()} messages · {plan.whatsapp_number_limit} WhatsApp numbers · {plan.days} days</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge>{plan.is_active ? "Active" : "Hidden"}</Badge>
                    <Button size="sm" variant="outline" onClick={() => editPlan(plan)}>Edit</Button>
                  </div>
                </div>
                {(plan.features ?? []).length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {plan.features.map((feature) => <li key={feature}>• {feature}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </CardContent></Card>
          <Card>
            <CardHeader><CardTitle>Payment settings</CardTitle><CardDescription>Customer checkout payment number and currency.</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-lg border border-border p-3 text-sm">
                <p className="text-muted-foreground">Receive number</p>
                <p className="font-mono font-semibold">{billingSettings.payment_receive_number ?? "01745479863"}</p>
              </div>
              <div className="rounded-lg border border-border p-3 text-sm">
                <p className="text-muted-foreground">Currency / Methods</p>
                <p>{billingSettings.currency ?? "BDT"} · {(billingSettings.payment_methods ?? "bkash,nagad").replaceAll(",", ", ")}</p>
              </div>
              <Button className="w-full" onClick={saveBillingSettings}>Edit payment settings</Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit" className="uc-page-enter pt-4">
          <Card><CardHeader><CardTitle>Admin audit log</CardTitle><CardDescription>All privileged platform actions are recorded.</CardDescription></CardHeader><CardContent className="space-y-2">
            {audit.map((entry) => <div key={entry.id} className="flex gap-3 rounded-lg border border-border p-3"><FileClock className="mt-0.5 size-4 text-muted-foreground" /><div><p className="text-sm font-medium">{entry.action}</p><p className="text-xs text-muted-foreground">{entry.actor_email ?? "Unknown"} · {entry.actor_role ?? "unknown"} · {new Date(entry.created_at).toLocaleString()}</p></div></div>)}
          </CardContent></Card>
        </TabsContent>
        </div>
      </Tabs>

      <Dialog open={!!planTarget} onOpenChange={(open) => { if (!open) setPlanTarget(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit subscription package</DialogTitle>
            <DialogDescription>Configure package name, price, quota, duration and included features.</DialogDescription>
          </DialogHeader>
          {planDraft && (
            <div className="grid gap-3">
              <div className="space-y-1"><Label>Package name</Label><Input value={planDraft.name} onChange={(e) => setPlanDraft({ ...planDraft, name: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>Price (BDT)</Label><Input type="number" value={planDraft.price} onChange={(e) => setPlanDraft({ ...planDraft, price: e.target.value })} /></div>
                <div className="space-y-1"><Label>Validity (days)</Label><Input type="number" value={planDraft.days} onChange={(e) => setPlanDraft({ ...planDraft, days: e.target.value })} /></div>
              </div>
              <div className="space-y-1"><Label>Message limit</Label><Input type="number" value={planDraft.messageLimit} onChange={(e) => setPlanDraft({ ...planDraft, messageLimit: e.target.value })} /></div>
              <div className="space-y-1"><Label>WhatsApp number limit</Label><Input type="number" min={1} step={1} value={planDraft.whatsappNumberLimit} onChange={(e) => setPlanDraft({ ...planDraft, whatsappNumberLimit: e.target.value })} /></div>
              <div className="space-y-2">
                <Label>Included features</Label>
                <div className="grid max-h-52 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-border p-3 sm:grid-cols-2">
                  {FEATURE_OPTIONS.map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={planDraft.features.split("\n").some((feature) => feature.toLowerCase().includes(label.toLowerCase()))}
                        onChange={(event) => {
                          const lines = planDraft.features.split("\n").map((line) => line.trim()).filter(Boolean);
                          const next = event.target.checked
                            ? [...lines.filter((line) => line.toLowerCase() !== label.toLowerCase()), label]
                            : lines.filter((line) => line.toLowerCase() !== label.toLowerCase());
                          setPlanDraft({ ...planDraft, features: next.join("\n") });
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-1"><Label>Custom feature text</Label><Textarea value={planDraft.features} onChange={(e) => setPlanDraft({ ...planDraft, features: e.target.value })} /></div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPlanTarget(null)}>Cancel</Button>
            <Button onClick={savePlan}>Save package</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!assignPlanTarget} onOpenChange={(open) => { if (!open) setAssignPlanTarget(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Assign package manually</DialogTitle>
            <DialogDescription>{assignPlanTarget?.name}: set a package and optional account feature overrides.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label>Subscription package</Label>
              <select className="h-9 w-full rounded-md border border-border bg-background px-3" value={assignPlanId} onChange={(e) => setAssignPlanId(e.target.value)}>
                {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} — ৳{plan.price_bdt} — {plan.message_limit} messages</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Feature overrides</Label>
              <div className="grid max-h-52 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-border p-3 sm:grid-cols-2">
                {FEATURE_OPTIONS.map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={featureOverrides[key] === true}
                      onChange={(event) => setFeatureOverrides((old) => ({ ...old, [key]: event.target.checked }))}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignPlanTarget(null)}>Cancel</Button>
            <Button onClick={confirmAssignPlan}>Assign package</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!archiveTarget} onOpenChange={(open) => { if (!open) setArchiveTarget(null); }}>
        <DialogContent><DialogHeader><DialogTitle>Archive customer</DialogTitle><DialogDescription>Provide a reason. The account will be paused.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label>Archive reason</Label><Textarea value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} /></div>
          <DialogFooter><Button variant="outline" onClick={() => setArchiveTarget(null)}>Cancel</Button><Button onClick={async () => { if (!archiveTarget || !archiveReason.trim()) return; await accountAction(archiveTarget.id, "archive_account", { reason: archiveReason }); setArchiveTarget(null); }}>Archive</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent><DialogHeader><DialogTitle>Permanently delete customer</DialogTitle><DialogDescription>This action is owner-only and removes the account and auth users.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label>Type DELETE to confirm</Label><Input value={deleteConfirmation} onChange={(e) => setDeleteConfirmation(e.target.value)} /></div>
          <DialogFooter><Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button><Button variant="destructive" disabled={deleteConfirmation !== "DELETE"} onClick={async () => { if (!deleteTarget) return; await accountAction(deleteTarget.id, "delete_account", { confirmed: true }); setDeleteTarget(null); }}>Delete permanently</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!impersonateTarget} onOpenChange={(open) => { if (!open) setImpersonateTarget(null); }}>
        <DialogContent><DialogHeader><DialogTitle>Open customer account</DialogTitle><DialogDescription>Provide a support reason. This action is audited.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label>Support reason</Label><Textarea value={impersonateReason} onChange={(e) => setImpersonateReason(e.target.value)} /></div>
          <DialogFooter><Button variant="outline" onClick={() => setImpersonateTarget(null)}>Cancel</Button><Button onClick={confirmImpersonate} disabled={!impersonateReason.trim()}>Open account</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={staffModalOpen} onOpenChange={setStaffModalOpen}>
        <DialogContent><DialogHeader><DialogTitle>Add platform staff</DialogTitle><DialogDescription>The account must already exist in Supabase Auth.</DialogDescription></DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1"><Label>Email</Label><Input value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} /></div>
            <div className="space-y-1"><Label>Role</Label><select className="h-9 w-full rounded-md border border-border bg-background px-3" value={staffRole} onChange={(e) => setStaffRole(e.target.value)}><option value="viewer">Viewer</option><option value="support">Support</option><option value="finance">Finance</option><option value="admin">Admin</option></select></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setStaffModalOpen(false)}>Cancel</Button><Button onClick={confirmAddStaff}>Add staff</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removeStaffTarget} onOpenChange={(open) => { if (!open) setRemoveStaffTarget(null); }}>
        <DialogContent><DialogHeader><DialogTitle>Remove staff role</DialogTitle><DialogDescription>The owner role cannot be removed.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setRemoveStaffTarget(null)}>Cancel</Button><Button variant="destructive" onClick={confirmRemoveStaff}>Remove role</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editSubscriptionTarget} onOpenChange={(open) => { if (!open) setEditSubscriptionTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit subscription</DialogTitle>
            <DialogDescription>{editSubscriptionTarget?.name}: update expiry date and message limit directly.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label>Expiry date</Label>
              <Input type="date" value={newExpiryDate} onChange={(e) => setNewExpiryDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Message limit</Label>
              <Input type="number" min={0} step={1} value={newMessageLimit} onChange={(e) => setNewMessageLimit(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditSubscriptionTarget(null)}>Cancel</Button>
            <Button onClick={updateSubscription}>Save changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paymentSettingsOpen} onOpenChange={setPaymentSettingsOpen}>
        <DialogContent><DialogHeader><DialogTitle>Payment settings</DialogTitle><DialogDescription>Configure the customer checkout receive number and currency.</DialogDescription></DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1"><Label>Receive number</Label><Input value={paymentNumberDraft} onChange={(e) => setPaymentNumberDraft(e.target.value)} /></div>
            <div className="space-y-1"><Label>Currency</Label><select className="h-9 w-full rounded-md border border-border bg-background px-3" value={paymentCurrencyDraft} onChange={(e) => setPaymentCurrencyDraft(e.target.value)}><option value="BDT">BDT</option><option value="USD">USD</option><option value="OTHER">OTHER</option></select></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setPaymentSettingsOpen(false)}>Cancel</Button><Button onClick={confirmBillingSettings}>Save settings</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
