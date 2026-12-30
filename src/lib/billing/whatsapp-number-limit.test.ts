import { describe, expect, it } from "vitest";
import { canAddWhatsAppNumber } from "./whatsapp-number-limit";

describe("canAddWhatsAppNumber", () => {
  it("allows another connection below the plan limit", () => {
    expect(canAddWhatsAppNumber(1, 2)).toBe(true);
  });

  it("blocks connections at or above the plan limit", () => {
    expect(canAddWhatsAppNumber(2, 2)).toBe(false);
    expect(canAddWhatsAppNumber(3, 2)).toBe(false);
  });
});
