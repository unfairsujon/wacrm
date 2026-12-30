import { describe, expect, it } from "vitest";
import { getRequiredFeatureForPath } from "./feature-routes";

describe("getRequiredFeatureForPath", () => {
  it("gates feature pages and their nested routes", () => {
    expect(getRequiredFeatureForPath("/inbox")).toBe("shared_inbox");
    expect(getRequiredFeatureForPath("/broadcasts/new")).toBe("broadcasts");
    expect(getRequiredFeatureForPath("/api/account/members")).toBe("team");
    expect(getRequiredFeatureForPath("/api/whatsapp/send")).toBe("shared_inbox");
  });

  it("gates feature-backed settings tabs but keeps account settings available", () => {
    expect(
      getRequiredFeatureForPath("/settings", new URLSearchParams("tab=api")),
    ).toBe("api");
    expect(
      getRequiredFeatureForPath("/settings", new URLSearchParams("tab=profile")),
    ).toBeNull();
  });

  it("does not gate billing, webhooks, or the entitlement lookup", () => {
    expect(getRequiredFeatureForPath("/billing")).toBeNull();
    expect(getRequiredFeatureForPath("/api/whatsapp/webhook")).toBeNull();
    expect(getRequiredFeatureForPath("/api/account/entitlements")).toBeNull();
  });
});
