import { FlattenedSign, generateKeyPair } from "jose";
import { describe, expect, it, vi } from "vitest";
import { verifyModoNotification } from "./modo-client";

const mocks = vi.hoisted(() => ({ resolveKey: vi.fn() }));
vi.mock("jose", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jose")>()),
  createRemoteJWKSet: () => mocks.resolveKey,
}));

describe("MODO signed notifications", () => {
  it("accepts the signed operation and rejects changes to the status or amount", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    mocks.resolveKey.mockResolvedValue(publicKey);
    const payment = {
      id: "090dc92b-311d-44aa-8acf-c164ee6a94d9",
      external_intention_id: "84db2d07-05c1-4e1d-8c8d-3f2a4b44989f",
      amount: 50,
      status: "ACCEPTED",
    };
    const signature = await new FlattenedSign(
      new TextEncoder().encode(JSON.stringify(payment)),
    )
      .setProtectedHeader({ alg: "RS256" })
      .sign(privateKey);

    await expect(
      verifyModoNotification("preprod", { ...payment, signature }),
    ).resolves.toEqual(payment);
    await expect(
      verifyModoNotification("preprod", { ...payment, amount: 5, signature }),
    ).resolves.toBeNull();
    await expect(
      verifyModoNotification("preprod", {
        ...payment,
        status: "REJECTED",
        signature,
      }),
    ).resolves.toBeNull();
    await expect(
      verifyModoNotification("preprod", payment),
    ).resolves.toBeNull();
  });
});
