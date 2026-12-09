"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Ban,
  Building2,
  CreditCard,
  Eye,
  FileClock,
  LayoutDashboard,
  Pause,
  Shield,
  Trash2,
  UserCog,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface AccountRow {
  id: string;
  name: string;
  owner_email: string | null;
  owner_name: string | null;
  whatsapp_phone: string | null;
  whatsapp_status: string;
  trial_ends_at: string;
  subscription_active_until: string | null;
  is_banned: boolean;
  is_paused: boolean;
  archived_at: string | null;
  message_quota_limit: number;
  messages_used_this_period: number;
  current_plan_name: string | null;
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

export default function AdminDashboardPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [overview, setOverview] = useState<Record<string, number> | null>(null);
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

  const fetchAll = useCallback(async () => {
    setError("");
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
    } catch {
      setError("Failed to load the admin dashboard.");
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
    const reason = window.prompt(`Why is ${account.name} being archived?`);
    if (!reason?.trim()) return;
    await accountAction(account.id, "archive_account", { reason });
  };

  const deleteAccount = async (account: AccountRow) => {
    const first = window.prompt(`Type DELETE to permanently delete "${account.name}"`);
    if (first !== "DELETE") return;
    await accountAction(account.id, "delete_account", { confirmed: true });
  };

  const impersonate = async (account: AccountRow) => {
    const reason = window.prompt(`Support reason for opening ${account.name} (required):`);
    if (!reason?.trim()) return;
    const response = await fetch("/api/admin/impersonate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: account.id, reason }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "Could not start impersonation");
      return;
    }
    window.open(body.actionLink, "_blank", "noopener,noreferrer");
  };

  const addStaff = async () => {
    const email = window.prompt("Existing Supabase user email:");
    if (!email?.trim()) return;
    const role = window.prompt("Role: admin, support, finance, or viewer")?.toLowerCase();
    if (!["admin", "support", "finance", "viewer"].includes(role ?? "")) return;
    const response = await fetch("/api/admin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), role }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not add staff");
      return;
    }
    await fetchAll();
  };

  const removeStaff = async (userId: string) => {
    if (!window.confirm("Remove this staff role? The owner's role will never be removed.")) return;
    await fetch("/api/admin/staff", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    await fetchAll();
  };


  const editPlan = async (plan: PlanRow) => {
    const name = window.prompt("Package name", plan.name);
    if (name === null) return;
    const price = window.prompt("Monthly/plan price (BDT)", String(plan.price_bdt));
    if (price === null) return;
    const messageLimit = window.prompt("Message limit", String(plan.message_limit));
    if (messageLimit === null) return;
    const days = window.prompt("Validity in days", String(plan.days));
    if (days === null) return;
    const features = window.prompt(
      "Package features (one per line)",
      (plan.features ?? []).join("\n"),
    );
    if (features === null) return;
    const response = await fetch("/api/admin/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: plan.id,
        slug: plan.slug,
        name: name.trim(),
        price_bdt: Number(price),
        message_limit: Number(messageLimit),
        days: Number(days),
        features: features.split("\n").map((item) => item.trim()).filter(Boolean),
        is_active: plan.is_active,
      }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not update package");
      return;
    }
    await fetchAll();
  };

  const saveBillingSettings = async () => {
    const paymentReceiveNumber = window.prompt(
      "bKash/Nagad payment receive number",
      billingSettings.payment_receive_number ?? "",
    );
    if (paymentReceiveNumber === null) return;
    const currency = window.prompt(
      "Currency (BDT, USD or OTHER)",
      billingSettings.currency ?? "BDT",
    );
    if (currency === null) return;
    const response = await fetch("/api/admin/billing-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentReceiveNumber: paymentReceiveNumber.trim(),
        paymentMethods: ["bkash", "nagad"],
        currency: currency.trim().toUpperCase(),
      }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || "Could not save billing settings");
      return;
    }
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

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Super Admin</h1>
          <p className="text-sm text-muted-foreground">Platform, customer, payment and staff operations</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => router.push("/")}>
            <ArrowLeft className="mr-1 size-4" />
            Public site
          </Button>
          <Button variant="outline" size="sm" onClick={() => router.push("/dashboard")}>
            <LayoutDashboard className="mr-1 size-4" />
            CRM Dashboard
          </Button>
          <Badge variant="outline"><Shield className="mr-1 size-3" />Owner-controlled</Badge>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">{error}</div>}

      <Tabs defaultValue="overview" className="w-full">
        <TabsList className="grid h-auto w-full grid-cols-3 gap-1 lg:grid-cols-6">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="customers">Customers</TabsTrigger>
          <TabsTrigger value="staff">Staff</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="plans">Plans</TabsTrigger>
          <TabsTrigger value="audit">Audit</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4 pt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {([
              ["Total accounts", overview?.totalAccounts ?? 0, Users],
              ["Active", overview?.activeAccounts ?? 0, Activity],
              ["Pending payments", overview?.pendingPayments ?? 0, CreditCard],
              ["Soft usage alerts", overview?.atSoftLimit ?? 0, Pause],
            ] as const).map(([label, value, Icon]) => (
              <Card key={String(label)}>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardDescription>{String(label)}</CardDescription>
                  <Icon className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent><p className="text-3xl font-bold">{String(value)}</p></CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="customers" className="space-y-4 pt-4">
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
                const usage = account.message_quota_limit > 0
                  ? Math.round(account.messages_used_this_period / account.message_quota_limit * 100)
                  : 0;
                return (
                  <div key={account.id} className="grid gap-3 rounded-lg border border-border p-4 lg:grid-cols-[1fr_180px_180px_auto] lg:items-center">
                    <div>
                      <p className="font-semibold text-foreground">{account.name}</p>
                      <p className="text-xs text-muted-foreground">{account.current_plan_name ?? "No plan"} · {account.messages_used_this_period}/{account.message_quota_limit} messages ({usage}%)</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {account.owner_email ?? "No owner email"}
                        {account.whatsapp_phone ? ` · WhatsApp ${account.whatsapp_phone}` : " · WhatsApp not connected"}
                      </p>
                    </div>
                    <div>
                      {account.archived_at ? <Badge variant="secondary">Archived</Badge>
                        : account.is_banned ? <Badge variant="destructive">Banned</Badge>
                        : account.is_paused ? <Badge variant="outline">Paused</Badge>
                        : <Badge>Active</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">Trial ends {new Date(account.trial_ends_at).toLocaleDateString()}</div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => impersonate(account)}><Eye className="mr-1 size-3" />Open</Button>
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

        <TabsContent value="staff" className="space-y-4 pt-4">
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

        <TabsContent value="payments" className="pt-4">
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
                    <p className="text-xs text-muted-foreground">৳{plan.price_bdt} · {plan.message_limit.toLocaleString()} messages · {plan.days} days</p>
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

        <TabsContent value="audit" className="pt-4">
          <Card><CardHeader><CardTitle>Admin audit log</CardTitle><CardDescription>All privileged platform actions are recorded.</CardDescription></CardHeader><CardContent className="space-y-2">
            {audit.map((entry) => <div key={entry.id} className="flex gap-3 rounded-lg border border-border p-3"><FileClock className="mt-0.5 size-4 text-muted-foreground" /><div><p className="text-sm font-medium">{entry.action}</p><p className="text-xs text-muted-foreground">{entry.actor_email ?? "Unknown"} · {entry.actor_role ?? "unknown"} · {new Date(entry.created_at).toLocaleString()}</p></div></div>)}
          </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
