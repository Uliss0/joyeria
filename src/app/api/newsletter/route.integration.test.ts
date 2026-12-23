import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    newsletterSubscriber: {
      findUnique: mocks.findUnique,
      create: mocks.create,
      update: mocks.update,
    },
  },
}));

import { POST } from "./route";
import { GET as UNSUBSCRIBE } from "./unsubscribe/route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("BREVO_API_KEY", "brevo-test-key");
  vi.stubEnv("BREVO_MARKETING_LIST_ID", "7");
  vi.stubEnv("ORDER_EMAIL_ENABLED", "false");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("newsletter subscription and Brevo sync", () => {
  it("subscribes a new email, stores locally, and syncs contact into the Brevo marketing list", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation(async ({ data }) => ({
      id: "sub-1",
      ...data,
      updatedAt: new Date(),
    }));
    mocks.update.mockResolvedValue({});
    mocks.fetch.mockResolvedValue(new Response(null, { status: 201 }));

    const response = await POST(
      new Request("https://mokshajoyeria.com/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "Clienta@Ejemplo.com",
          name: "Lucia",
          source: "footer",
        }),
      }),
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "clienta@ejemplo.com",
          status: "SUBSCRIBED",
          source: "footer",
        }),
      }),
    );

    const [url, req] = mocks.fetch.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/contacts");
    expect(req.headers["api-key"]).toBe("brevo-test-key");
    expect(JSON.parse(req.body)).toMatchObject({
      email: "clienta@ejemplo.com",
      listIds: [7],
      emailBlacklisted: false,
      updateEnabled: true,
    });
  });

  it("silently ignores honeypot bot submissions without touching DB or Brevo", async () => {
    const response = await POST(
      new Request("https://mokshajoyeria.com/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "bot@spam.test",
          website: "http://spam.test",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("unsubscribes via secure token and blacklists contact in Brevo", async () => {
    const token = "a".repeat(48);
    mocks.findUnique.mockResolvedValue({
      id: "sub-1",
      email: "clienta@ejemplo.com",
      status: "SUBSCRIBED",
    });
    mocks.update.mockResolvedValue({});
    mocks.fetch.mockResolvedValue(new Response(null, { status: 204 }));

    const response = await UNSUBSCRIBE(
      new Request(
        `https://mokshajoyeria.com/api/newsletter/unsubscribe?token=${token}`,
      ),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Suscripción cancelada");
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "sub-1" },
        data: expect.objectContaining({ status: "UNSUBSCRIBED" }),
      }),
    );
    const [url, req] = mocks.fetch.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/contacts/clienta%40ejemplo.com");
    expect(req.method).toBe("PUT");
    expect(JSON.parse(req.body)).toMatchObject({
      emailBlacklisted: true,
      unlinkListIds: [7],
    });
  });
});
