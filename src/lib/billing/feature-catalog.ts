export const PLAN_FEATURES = [
  { key: "shared_inbox", label: "Shared inbox" },
  { key: "contacts", label: "Contacts and tags" },
  { key: "pipelines", label: "Sales pipelines" },
  { key: "broadcasts", label: "Broadcast campaigns" },
  { key: "automations", label: "Automations" },
  { key: "flows", label: "No-code flows" },
  { key: "ai", label: "AI replies" },
  { key: "analytics", label: "Advanced reports" },
  { key: "api", label: "Public API" },
  { key: "team", label: "Team management" },
  { key: "integrations", label: "Custom integrations" },
  { key: "priority_support", label: "Priority support" },
] as const;

export type PlanFeatureKey = (typeof PLAN_FEATURES)[number]["key"];

export const DEFAULT_PLAN_FEATURES: Record<string, PlanFeatureKey[]> = {
  basic: ["shared_inbox", "contacts"],
  standard: ["shared_inbox", "contacts", "pipelines", "broadcasts", "automations"],
  premium: ["shared_inbox", "contacts", "pipelines", "broadcasts", "automations", "flows", "ai", "analytics", "api", "team", "priority_support"],
  ultra: ["shared_inbox", "contacts", "pipelines", "broadcasts", "automations", "flows", "ai", "analytics", "api", "team", "integrations", "priority_support"],
};
