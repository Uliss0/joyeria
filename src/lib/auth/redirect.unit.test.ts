import { describe, expect, it } from "vitest";
import { getSafeCallbackUrl } from "./redirect";

describe("sign-in return destination", () => {
  it.each([
    "/checkout",
    "/checkout/success?orderId=order-1",
    "/cuenta/pedidos?estado=pending#pedido",
  ])("preserves a local purchase destination %s", (path) => {
    expect(getSafeCallbackUrl(path)).toBe(path);
  });
  it.each([
    undefined,
    null,
    ["/checkout"],
    "https://other.example/checkout",
    "//other.example",
    "/\\other.example",
    "/a/..//other.example",
    "/%5cother.example",
    "/\n/other.example",
    "javascript:alert(1)",
    " /checkout",
  ])("rejects unsafe or malformed return paths %s", (path) => {
    expect(getSafeCallbackUrl(path)).toBe("/");
  });
});
