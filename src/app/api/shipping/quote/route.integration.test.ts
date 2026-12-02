import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  products: vi.fn(),
  quote: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
  prisma: { product: { findMany: mocks.products } },
}));
vi.mock("@/lib/shipping/quote", () => ({ resolveShippingQuote: mocks.quote }));
import { POST } from "./route";

function request(
  body: unknown = {
    zipCode: "8000",
    items: [{ productId: "product-a", quantity: 2 }],
  },
) {
  return new Request("https://shop.example/api/shipping/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ user: { id: "user-a", role: "USER" } });
  mocks.products.mockResolvedValue([
    { id: "product-a", price: new Prisma.Decimal("19999.99"), stock: 5 },
  ]);
  mocks.quote.mockResolvedValue({
    options: [],
    subtotal: 39999.98,
    expiresAt: "2026-11-03T15:10:00Z",
  });
});

describe("shipping quote endpoint", () => {
  it("uses database prices and grouped quantities instead of the browser subtotal", async () => {
    const response = await POST(
      request({
        zipCode: "8000",
        subtotal: 1000000,
        items: [
          { productId: "product-a", quantity: 1, price: 1 },
          { productId: "product-a", quantity: 2, price: 1 },
        ],
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.products).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ["product-a"] }, isActive: true },
      }),
    );
    expect(mocks.quote).toHaveBeenCalledWith({
      zipCode: "8000",
      subtotal: 59999.97,
      itemCount: 3,
      insuranceSelected: false,
    });
  });

  it("requires a signed in user before accessing products", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
    expect(mocks.products).not.toHaveBeenCalled();
  });

  it.each([
    { zipCode: "bad", items: [{ productId: "product-a", quantity: 1 }] },
    { zipCode: "8000", items: [{ productId: "product-a", quantity: 0 }] },
    { zipCode: "8000", items: [{ productId: "product-a", quantity: 1.5 }] },
    { zipCode: "8000", items: [] },
    { zipCode: "8000", items: [{ productId: "product-a", quantity: 1 }], insuranceSelected: "yes" },
  ])("rejects malformed cart input before database access", async (body) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(mocks.products).not.toHaveBeenCalled();
    expect(mocks.quote).not.toHaveBeenCalled();
  });

  it("allows repricing after an earlier checkout reserved the stock, but rejects missing products", async () => {
    mocks.products.mockResolvedValue([
      { id: "product-a", price: new Prisma.Decimal("19999.99"), stock: 0 },
    ]);
    expect(
      (
        await POST(
          request({
            zipCode: "8000",
            items: [
              { productId: "product-a", quantity: 3 },
              { productId: "product-a", quantity: 3 },
            ],
          }),
        )
      ).status,
    ).toBe(200);
    expect(mocks.quote).toHaveBeenCalledWith({
      zipCode: "8000",
      subtotal: 119999.94,
      itemCount: 6,
      insuranceSelected: false,
    });
    mocks.quote.mockClear();
    mocks.products.mockResolvedValue([]);
    expect((await POST(request())).status).toBe(409);
    expect(mocks.quote).not.toHaveBeenCalled();
  });
});
