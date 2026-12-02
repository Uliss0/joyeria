import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  findAddresses: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.getSession }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
  prisma: { address: { findMany: mocks.findAddresses } },
}));

import { GET } from "./route";

beforeEach(() => {
  mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
  const addresses = [
    {
      id: "saved",
      userId: "user-1",
      isSaved: true,
      isDefault: true,
      type: "SHIPPING",
      firstName: "Ana",
    },
    {
      id: "order-snapshot",
      userId: "user-1",
      isSaved: false,
      isDefault: false,
      type: "SHIPPING",
      firstName: "Ana",
    },
    {
      id: "other-user",
      userId: "user-2",
      isSaved: true,
      isDefault: true,
      type: "SHIPPING",
      firstName: "Otro",
    },
  ];
  mocks.findAddresses.mockImplementation(async ({ where }) =>
    addresses.filter((address) =>
      Object.entries(where).every(
        ([key, value]) => address[key as keyof typeof address] === value,
      ),
    ),
  );
});

describe("GET /api/addresses saved address book", () => {
  it("returns saved addresses for the owner and leaves order-only snapshots hidden", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(
      (await response.json()).addresses.map(
        (address: { id: string }) => address.id,
      ),
    ).toEqual(["saved"]);
  });

  it.each([null, { user: {} }])(
    "requires a real session identity before querying addresses: %j",
    async (session) => {
      mocks.getSession.mockResolvedValue(session);
      expect((await GET()).status).toBe(401);
      expect(mocks.findAddresses).not.toHaveBeenCalled();
    },
  );
});
