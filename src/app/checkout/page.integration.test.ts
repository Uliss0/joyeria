import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  redirect: vi.fn(),
  shipping: vi.fn(),
}));
vi.mock("@/lib/shipping/settings", () => ({
  getShippingSettings: mocks.shipping,
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/features/checkout/Checkout", () => ({ default: () => null }));
import CheckoutPage from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.shipping.mockResolvedValue({ workflow: "api" });
  mocks.redirect.mockImplementation(() => {
    throw new Error("REDIRECT");
  });
});

describe("checkout entry", () => {
  it.each([null, { user: {} }])(
    "requests authentication before starting an unauthenticated checkout",
    async (session) => {
      mocks.session.mockResolvedValue(session);
      await expect(CheckoutPage()).rejects.toThrow("REDIRECT");
      expect(mocks.redirect).toHaveBeenCalledWith(
        "/auth/signin?callbackUrl=%2Fcheckout",
      );
      expect(mocks.shipping).not.toHaveBeenCalled();
    },
  );
  it("binds the restored purchase draft to the signed-in customer", async () => {
    mocks.session.mockResolvedValue({ user: { id: "customer-1" } });
    const page = await CheckoutPage();
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(page.props.customerId).toBe("customer-1");
    expect(page.props.shippingWorkflow).toBe("api");
  });
});
