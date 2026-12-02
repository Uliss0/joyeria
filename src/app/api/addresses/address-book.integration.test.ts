import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  find: vi.fn(),
  transaction: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  next: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    address: { findFirst: mocks.find },
    $transaction: mocks.transaction,
  },
}));
import { PUT, DELETE } from "./[addressId]/route";
import { PUT as SET_DEFAULT } from "./[addressId]/set-default/route";

const body = {
  firstName: "Ana",
  lastName: "Prueba",
  address1: "Calle 123",
  city: "Bahía Blanca",
  state: "Buenos Aires",
  zipCode: "8000",
  country: "Argentina",
};
const request = () =>
  new NextRequest("https://shop.example/api/addresses/address-1", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const context = () => ({ params: Promise.resolve({ addressId: "address-1" }) });

beforeEach(() => {
  mocks.session.mockResolvedValue({ user: { id: "customer-1" } });
  mocks.find.mockImplementation(async ({ where }) =>
    where.isSaved ? null : { id: "address-1", isSaved: false },
  );
  mocks.transaction.mockImplementation(async (action) =>
    action({
      address: {
        update: mocks.update,
        delete: mocks.remove,
        findFirst: mocks.next,
      },
    }),
  );
});

describe("historical shipping addresses", () => {
  it.each([PUT, DELETE, SET_DEFAULT])(
    "does not let address-book actions modify a hidden order snapshot",
    async (action) => {
      expect((await action(request(), context())).status).toBe(404);
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );
  it("removes a saved address without deleting historical data or promoting an order snapshot", async () => {
    mocks.find.mockResolvedValue({
      id: "address-1",
      isSaved: true,
      isDefault: true,
    });
    mocks.next.mockImplementation(async ({ where }) => ({
      id: where.isSaved ? "saved-2" : "order-snapshot",
    }));
    const result = await DELETE(request(), context());
    expect(result.status).toBe(200);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "address-1" },
      data: { isSaved: false, isDefault: false },
    });
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "saved-2" },
      data: { isDefault: true },
    });
  });
});
