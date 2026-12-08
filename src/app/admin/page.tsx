"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface AdminUser {
  id: string;
  name: string;
  trial_ends_at: string;
  is_banned: boolean;
  is_paused: boolean;
  message_quota_limit: number;
  messages_used_this_period: number;
}

interface AdminPlan {
  id: string;
  name: string;
  price_bdt: number;
  message_limit: number;
  days: number;
  is_active: boolean;
}

interface AdminPayment {
  id: string;
  status: string;
  method: string;
  plan: string;
  amount_bdt: number;
  sender_number: string;
  trx_id: string;
  accounts: { name: string } | null;
}

export default function AdminDashboardPage() {
  const [error, setError] = useState("");

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [payments, setPayments] = useState<AdminPayment[]>([]);

  // New Plan form state
  const [newPlanName, setNewPlanName] = useState("");
  const [newPlanPrice, setNewPlanPrice] = useState("");
  const [newPlanLimit, setNewPlanLimit] = useState("");

  const fetchAll = useCallback(async () => {
    setError("");
    try {
      const responses = await Promise.all([
        fetch("/api/admin/users"),
        fetch("/api/admin/plans"),
        fetch("/api/platform-admin/payments?status=all"),
      ]);
      const bodies = await Promise.all(
        responses.map((response) =>
          response.json() as Promise<{ error?: string; users?: AdminUser[]; plans?: AdminPlan[]; payments?: AdminPayment[] }>,
        ),
      );
      const failedIndex = responses.findIndex((response) => !response.ok);
      if (failedIndex !== -1) {
        setError(bodies[failedIndex].error || `Request failed (${responses[failedIndex].status})`);
        return;
      }

      setUsers(bodies[0].users ?? []);
      setPlans(bodies[1].plans ?? []);
      setPayments(bodies[2].payments ?? []);
    } catch (err) {
      console.error("[AdminDashboardPage] failed to load admin data:", err);
      setError("Failed to load admin data. Please try again.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchAll();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchAll]);

  const handleAction = async (accountId: string, action: string, extra = {}) => {
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId, action, ...extra }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || `Request failed (${response.status})`);
      return;
    }
    await fetchAll();
  };

  const handlePaymentAction = async (id: string, action: "approve" | "reject") => {
    const response = await fetch(`/api/platform-admin/payments/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || `Request failed (${response.status})`);
      return;
    }
    await fetchAll();
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const response = await fetch("/api/admin/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newPlanName,
        price_bdt: Number(newPlanPrice),
        message_limit: Number(newPlanLimit),
        days: 30,
        is_active: true,
      }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error || `Request failed (${response.status})`);
      return;
    }
    setNewPlanName("");
    setNewPlanPrice("");
    setNewPlanLimit("");
    await fetchAll();
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 bg-background px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground">UNFAIR CHART — Super Admin Panel</h1>
      </div>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

      <Tabs defaultValue="users" className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="users">User Management</TabsTrigger>
          <TabsTrigger value="payments">Payment Approvals ({payments.filter(p => p.status === 'pending').length})</TabsTrigger>
          <TabsTrigger value="plans">Dynamic Plans Manager</TabsTrigger>
        </TabsList>

        {/* USERS TAB */}
        <TabsContent value="users" className="space-y-4 pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Registered Accounts ({users.length})</CardTitle>
              <CardDescription>Manage user bans, account status, and message quotas.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="p-3">Account Name</th>
                      <th className="p-3">Status / Trial</th>
                      <th className="p-3">Messages Used / Limit</th>
                      <th className="p-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} className="border-b border-border/50">
                        <td className="p-3 font-medium text-foreground">{u.name}</td>
                        <td className="p-3">
                          {u.is_banned ? (
                            <Badge variant="destructive">Banned</Badge>
                          ) : u.is_paused ? (
                            <Badge variant="outline" className="text-amber-500">Paused</Badge>
                          ) : (
                            <Badge variant="default">Active</Badge>
                          )}
                          <div className="text-xs text-muted-foreground mt-1">
                            Trial ends: {new Date(u.trial_ends_at).toLocaleDateString()}
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="font-semibold">{u.messages_used_this_period}</span> / {u.message_quota_limit} msgs
                        </td>
                        <td className="p-3 flex gap-2">
                          <Button
                            size="sm"
                            variant={u.is_banned ? "default" : "destructive"}
                            onClick={() => handleAction(u.id, "update_status", { is_banned: !u.is_banned, is_paused: u.is_paused, message_quota_limit: u.message_quota_limit })}
                          >
                            {u.is_banned ? "Unban" : "Ban"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleAction(u.id, "update_status", { is_banned: u.is_banned, is_paused: !u.is_paused, message_quota_limit: u.message_quota_limit })}
                          >
                            {u.is_paused ? "Resume" : "Pause"}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* PAYMENTS TAB */}
        <TabsContent value="payments" className="space-y-4 pt-4">
          <Card>
            <CardHeader>
              <CardTitle>bKash & Nagad Payment Requests</CardTitle>
              <CardDescription>Verify transaction IDs and approve or reject manual payments.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {payments.length === 0 && <p className="text-sm text-muted-foreground">No payment submissions found.</p>}
                {payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg border border-border p-4 bg-card">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">{p.accounts?.name || "Account"}</span>
                        <Badge>{p.method.toUpperCase()}</Badge>
                        <Badge variant="outline">{p.status}</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Plan: <span className="text-foreground font-semibold">{p.plan}</span> (৳{p.amount_bdt}) | Sender: <span className="font-mono">{p.sender_number}</span> | TrxID: <span className="font-mono text-primary font-bold">{p.trx_id}</span>
                      </p>
                    </div>
                    {p.status === "pending" && (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => handlePaymentAction(p.id, "approve")}>Approve</Button>
                        <Button size="sm" variant="destructive" onClick={() => handlePaymentAction(p.id, "reject")}>Reject</Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* PLANS TAB */}
        <TabsContent value="plans" className="space-y-4 pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Existing Subscription Plans</CardTitle>
                <CardDescription>Dynamic tiers managed for the public billing page.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {plans.map((pl) => (
                  <div key={pl.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                    <div>
                      <p className="font-semibold text-foreground">{pl.name}</p>
                      <p className="text-xs text-muted-foreground">৳{pl.price_bdt} | {pl.message_limit.toLocaleString()} Messages / {pl.days} Days</p>
                    </div>
                    <Badge variant={pl.is_active ? "default" : "secondary"}>{pl.is_active ? "Active" : "Hidden"}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Add New Plan</CardTitle>
                <CardDescription>Create a custom message quota package.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreatePlan} className="flex flex-col gap-4">
                  <div>
                    <label className="text-xs text-muted-foreground">Plan Name</label>
                    <Input placeholder="e.g. Pro 50k Pack" value={newPlanName} onChange={(e) => setNewPlanName(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Price (BDT)</label>
                    <Input type="number" placeholder="2500" value={newPlanPrice} onChange={(e) => setNewPlanPrice(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Message Limit</label>
                    <Input type="number" placeholder="50000" value={newPlanLimit} onChange={(e) => setNewPlanLimit(e.target.value)} required />
                  </div>
                  <Button type="submit">Create Plan</Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
