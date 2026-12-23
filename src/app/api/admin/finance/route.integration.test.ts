import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn(), findMany: vi.fn(),
  soldProducts: vi.fn(), findPayout: vi.fn(), upsertPayout: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  order: { aggregate: mocks.aggregate, groupBy: mocks.groupBy, findMany: mocks.findMany },
  orderItem: { findMany: mocks.soldProducts },
  developerPayout: { findUnique: mocks.findPayout, upsert: mocks.upsertPayout },
} }));

import { GET, POST } from "./route";

type Row = {
  method: string | null;
  status: string;
  total: number;
  createdAt: Date;
  modo?: { status: string; environment: string };
  payway?: { status: string; environment: string };
};
type Filter = {
  status?: { notIn: string[] };
  createdAt?: { gte: Date; lte: Date };
  AND?: Filter[];
  OR?: Array<{
    paymentMethod?: string | null | { not: string };
    modoPayment?: { is: NonNullable<Row["modo"]> };
    paywayPayment?: { is: NonNullable<Row["payway"]> };
  }>;
};
let rows: Row[];

// Evaluate the query against mixed payment fixtures, so dropping a filter changes
// actual totals rather than merely satisfying a snapshot of a Prisma argument.
function matches(row: Row, where: Filter): boolean {
  if (where.status?.notIn.includes(row.status)) return false;
  if (where.createdAt && (row.createdAt < where.createdAt.gte || row.createdAt > where.createdAt.lte)) return false;
  if (where.AND && !where.AND.every((clause) => matches(row, clause))) return false;
  if (where.OR && !where.OR.some((branch) => {
    if (branch.modoPayment) return row.modo?.status === branch.modoPayment.is.status &&
      row.modo?.environment === branch.modoPayment.is.environment;
    if (branch.paywayPayment) return row.payway?.status === branch.paywayPayment.is.status &&
      row.payway?.environment === branch.paywayPayment.is.environment;
    if (branch.paymentMethod && typeof branch.paymentMethod === "object") {
      return row.method !== null && row.method !== branch.paymentMethod.not;
    }
    return row.method === branch.paymentMethod;
  })) return false;
  return true;
}

beforeEach(() => {
  mocks.session.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
  const date = new Date();
  rows = [
    { method: "TRANSFERENCIA", status: "SHIPPED", total: 200, createdAt: date },
    { method: "TRANSFERENCIA", status: "CANCELLED", total: 700, createdAt: date },
    { method: "EFECTIVO", status: "REFUNDED", total: 800, createdAt: date },
    { method: "TRANSFERENCIA", status: "PENDING", total: 40, createdAt: date },
    { method: "EFECTIVO", status: "CONFIRMED", total: 60, createdAt: date },
    { method: "MERCADO_PAGO", status: "PENDING", total: 80, createdAt: date },
    { method: null, status: "PENDING", total: 20, createdAt: date },
    { method: "MODO", status: "PENDING", total: 500, createdAt: date, modo: { status: "OPEN", environment: "production" } },
    { method: "MODO", status: "CONFIRMED", total: 1000, createdAt: date, modo: { status: "ACCEPTED", environment: "preprod" } },
    { method: "PAYWAY", status: "PENDING", total: 600, createdAt: date, payway: { status: "PENDING", environment: "production" } },
    { method: "PAYWAY", status: "CONFIRMED", total: 1200, createdAt: date, payway: { status: "APPROVED", environment: "sandbox" } },
  ];
  mocks.aggregate.mockImplementation(async ({ where }: { where: Filter }) => {
    const eligible = rows.filter((row) => matches(row, where));
    return { _sum: { total: eligible.reduce((total, row) => total + row.total, 0) }, _count: { _all: eligible.length } };
  });
  mocks.groupBy.mockResolvedValue([]);
  mocks.findMany.mockResolvedValue([]);
  mocks.soldProducts.mockResolvedValue([]);
  mocks.findPayout.mockResolvedValue(null);
  mocks.upsertPayout.mockImplementation(async ({ create }: { create: { year: number; month: number; amount: number; paidAt: Date | null; notes: string | null } }) => create);
});

describe("admin finance", () => {
  it("keeps existing sales and fee totals across manual methods, excluding cancelled and refunded orders", async () => {
    const response = await GET(new NextRequest("https://shop.example/api/admin/finance?preset=all"));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.summary.totalSales).toBe(400);
    expect(payload.summary.orderCount).toBe(5);
    expect(payload.summary.developerFee).toBe(20);
    expect(mocks.aggregate).toHaveBeenCalledTimes(2);
    for (const call of mocks.aggregate.mock.calls) {
      expect(rows.filter((row) => matches(row, call[0].where)).map((row) => row.total)).toEqual([200, 40, 60, 80, 20]);
    }
    expect(rows.filter((row) => matches(row, mocks.findMany.mock.calls[0][0].where)).map((row) => row.total)).toEqual([200, 40, 60, 80, 20]);
    expect(rows.filter((row) => matches(row, mocks.soldProducts.mock.calls[0][0].where.order)).map((row) => row.total)).toEqual([200, 40, 60, 80, 20]);
  });

  it("records a monthly payout using the same order status policy as the dashboard", async () => {
    const response = await POST(new NextRequest("https://shop.example/api/admin/finance", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "mark-paid" }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).payout.amountPaid).toBe(20);
    expect(mocks.upsertPayout).toHaveBeenCalledTimes(1);
    expect(mocks.upsertPayout.mock.calls[0][0].create.amount).toBe(20);
    expect(mocks.upsertPayout.mock.calls[0][0].update.amount).toBe(20);
    expect(rows.filter((row) => matches(row, mocks.aggregate.mock.calls[0][0].where)).map((row) => row.total)).toEqual([200, 40, 60, 80, 20]);
  });

  it("counts a production MODO payment once confirmed", async () => {
    rows.push({ method: "MODO", status: "CONFIRMED", total: 600, createdAt: new Date(), modo: { status: "ACCEPTED", environment: "production" } });
    const response = await GET(new NextRequest("https://shop.example/api/admin/finance?preset=all"));
    expect((await response.json()).summary.totalSales).toBe(1000);
  });

  it("rejects a non-admin without reading sales or recording a payout", async () => {
    mocks.session.mockResolvedValue({ user: { id: "user-1", role: "USER" } });
    expect((await GET(new NextRequest("https://shop.example/api/admin/finance"))).status).toBe(401);
    expect((await POST(new NextRequest("https://shop.example/api/admin/finance", { method: "POST" }))).status).toBe(401);
    expect(mocks.aggregate).not.toHaveBeenCalled();
    expect(mocks.upsertPayout).not.toHaveBeenCalled();
  });
});
