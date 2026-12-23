import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findUser: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mocks.findUser } },
}));

import { authorizeCredentials } from "../credentials";

const password = "fixture-account-password";
const passwordHash = bcrypt.hashSync(password, 4);
const user = {
  id: "existing-account-17",
  email: "customer@example.test",
  name: "Cliente",
  role: "USER",
  password: passwordHash,
};

beforeEach(() => {
  mocks.findUser.mockResolvedValue({ ...user });
});

describe("database password authentication", () => {
  it.each([undefined, {}, { email: "customer@example.test" }, { password }])(
    "rejects incomplete credentials before querying accounts: %j",
    async (credentials) => {
      await expect(authorizeCredentials(credentials)).rejects.toThrow(
        "Email y contraseña son requeridos",
      );
      expect(mocks.findUser).not.toHaveBeenCalled();
    },
  );

  it("rejects the former hardcoded login when no database account exists", async () => {
    mocks.findUser.mockResolvedValue(null);
    await expect(
      authorizeCredentials({ email: "test@test.com", password: "password" }),
    ).rejects.toThrow("Credenciales inválidas");
    expect(mocks.findUser).toHaveBeenCalledWith({
      where: { email: "test@test.com" },
    });
  });

  it("does not grant the former mock password access to an existing account", async () => {
    mocks.findUser.mockResolvedValue({ ...user, email: "test@test.com" });
    await expect(
      authorizeCredentials({ email: "test@test.com", password: "password" }),
    ).rejects.toThrow("Credenciales inválidas");
  });

  it("requires a password hash for accounts created through another provider", async () => {
    mocks.findUser.mockResolvedValue({ ...user, password: null });
    await expect(
      authorizeCredentials({ email: user.email, password }),
    ).rejects.toThrow("Credenciales inválidas");
  });

  it("rejects an incorrect password using the actual bcrypt comparison", async () => {
    await expect(
      authorizeCredentials({
        email: user.email,
        password: "incorrect-fixture-password",
      }),
    ).rejects.toThrow("Credenciales inválidas");
  });

  it("returns the database identity and role only after bcrypt verifies the password", async () => {
    mocks.findUser.mockResolvedValue({ ...user, role: "ADMIN" });
    const authenticated = await authorizeCredentials({
      email: user.email,
      password,
    });
    expect(authenticated).toEqual({
      id: user.id,
      email: user.email,
      name: user.name,
      role: "ADMIN",
    });
    expect(authenticated).not.toHaveProperty("password");
    expect(authenticated.id).not.toBe("1");
  });

  it("normalizes email casing and whitespace before querying PostgreSQL", async () => {
    await authorizeCredentials({
      email: "  Customer@Example.TEST  ",
      password,
    });
    expect(mocks.findUser).toHaveBeenCalledWith({
      where: { email: "customer@example.test" },
    });
  });

  it("fails closed during database failure instead of substituting a test identity", async () => {
    mocks.findUser.mockRejectedValue(new Error("Database unavailable"));
    await expect(
      authorizeCredentials({ email: user.email, password }),
    ).rejects.toThrow("Database unavailable");
  });
});
