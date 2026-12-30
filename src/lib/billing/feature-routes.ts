import type { PlanFeatureKey } from "./feature-catalog";

const FEATURE_PATHS: Array<[string, PlanFeatureKey]> = [
  ["/api/account/api-keys", "api"],
  ["/api/account/members", "team"],
  ["/api/account/invitations", "team"],
  ["/api/account/transfer-ownership", "team"],
  ["/api/contacts", "contacts"],
  ["/api/products", "contacts"],
  ["/api/quick-replies", "shared_inbox"],
  ["/api/pipelines", "pipelines"],
  ["/api/broadcasts", "broadcasts"],
  ["/api/whatsapp/broadcast", "broadcasts"],
  ["/api/automations", "automations"],
  ["/api/flows", "flows"],
  ["/api/agents", "ai"],
  ["/api/ai", "ai"],
  ["/api/whatsapp/config", "shared_inbox"],
  ["/api/whatsapp/embedded-signup", "shared_inbox"],
  ["/api/whatsapp/media", "shared_inbox"],
  ["/api/whatsapp/react", "shared_inbox"],
  ["/api/whatsapp/config/verify-registration", "shared_inbox"],
  ["/api/whatsapp/send", "shared_inbox"],
  ["/api/whatsapp/templates", "shared_inbox"],
  ["/inbox", "shared_inbox"],
  ["/contacts", "contacts"],
  ["/pipelines", "pipelines"],
  ["/broadcasts", "broadcasts"],
  ["/automations", "automations"],
  ["/flows", "flows"],
  ["/agents", "ai"],
];

const SETTINGS_TAB_FEATURES: Partial<Record<string, PlanFeatureKey>> = {
  whatsapp: "shared_inbox",
  templates: "shared_inbox",
  "quick-replies": "shared_inbox",
  fields: "contacts",
  tags: "contacts",
  "custom-fields": "contacts",
  deals: "pipelines",
  members: "team",
  api: "api",
};

function pathMatches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function getRequiredFeatureForPath(
  pathname: string,
  searchParams?: URLSearchParams,
): PlanFeatureKey | null {
  if (pathname === "/settings") {
    return SETTINGS_TAB_FEATURES[searchParams?.get("tab") ?? ""] ?? null;
  }

  return FEATURE_PATHS.find(([prefix]) => pathMatches(pathname, prefix))?.[1] ?? null;
}
