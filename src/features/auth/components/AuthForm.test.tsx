// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { AuthForm } from "./AuthForm";

const mocks = vi.hoisted(() => ({ signIn: vi.fn() }));
vi.mock("next-auth/react", () => ({ signIn: mocks.signIn }));

beforeEach(() => mocks.signIn.mockResolvedValue(undefined));
afterEach(cleanup);

describe("authentication checkout return", () => {
  it.each([
    {
      mode: "signin" as const,
      switchText: "Regístrate ahora",
      switchPath: "/auth/signup",
    },
    {
      mode: "signup" as const,
      switchText: "Inicia sesión",
      switchPath: "/auth/signin",
    },
  ])(
    "keeps /checkout when switching $mode or signing in with Google",
    async ({ mode, switchText, switchPath }) => {
      render(<AuthForm mode={mode} callbackUrl="/checkout" />);
      expect(
        screen.getByRole("link", { name: switchText }).getAttribute("href"),
      ).toBe(`${switchPath}?callbackUrl=%2Fcheckout`);
      fireEvent.click(
        screen.getByRole("button", { name: "Continuar con Google" }),
      );
      await waitFor(() =>
        expect(mocks.signIn).toHaveBeenCalledWith("google", {
          callbackUrl: "/checkout",
        }),
      );
    },
  );

  it("does not forward an external callback to Google or the account switch link", async () => {
    render(<AuthForm mode="signin" callbackUrl="//outside.example/checkout" />);
    expect(
      screen
        .getByRole("link", { name: "Regístrate ahora" })
        .getAttribute("href"),
    ).toBe("/auth/signup?callbackUrl=%2F");
    fireEvent.click(
      screen.getByRole("button", { name: "Continuar con Google" }),
    );
    await waitFor(() =>
      expect(mocks.signIn).toHaveBeenCalledWith("google", { callbackUrl: "/" }),
    );
  });
});
