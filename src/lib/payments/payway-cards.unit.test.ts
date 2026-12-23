import { describe, expect, it } from "vitest";
import {
  detectPaywayMethodId,
  isValidLuhn,
  getPaywayCardMethod,
} from "./payway-cards";
import { parsePaywayInstallments } from "./payway-client";

describe("Payway card helpers and config parsing", () => {
  it("validates Luhn numbers and detects Argentine card brands for credit and debit", () => {
    expect(isValidLuhn("4507 9900 0000 4905")).toBe(true);
    expect(isValidLuhn("4507 9900 0000 4906")).toBe(false);

    expect(detectPaywayMethodId("4507990000004905", "credit")).toBe(1);
    expect(detectPaywayMethodId("4507990000004905", "debit")).toBe(31);
    expect(detectPaywayMethodId("5429800000000000", "credit")).toBe(104);
    expect(detectPaywayMethodId("5429800000000000", "debit")).toBe(105);
    expect(detectPaywayMethodId("371449635398431", "credit")).toBe(65);
    expect(detectPaywayMethodId("5895620000000000", "credit")).toBe(24);
    expect(detectPaywayMethodId("6042000000000000", "debit")).toBe(108);
    expect(getPaywayCardMethod(31)?.type).toBe("debit");
  });

  it("parses PAYWAY_INSTALLMENTS with safe defaults [1, 3] and always includes 1", () => {
    expect(parsePaywayInstallments(undefined)).toEqual([1, 3]);
    expect(parsePaywayInstallments("")).toEqual([1, 3]);
    expect(parsePaywayInstallments("3, 6, 3, invalid, 99")).toEqual([1, 3, 6]);
    expect(parsePaywayInstallments("1,3")).toEqual([1, 3]);
  });
});
