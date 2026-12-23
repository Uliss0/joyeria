// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DARK_MEDIA_QUERY,
  LIGHT_MEDIA_QUERY,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  applyTheme,
  getSavedTheme,
  getSystemTheme,
  persistThemeChoice,
  resolveTheme,
} from "./theme";

function mockColorScheme(preference: "dark" | "light" | "none") {
  const matchMediaMock = vi.fn((query: string) => ({
    matches:
      (preference === "dark" && query === DARK_MEDIA_QUERY) ||
      (preference === "light" && query === LIGHT_MEDIA_QUERY),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: matchMediaMock,
  });

  return matchMediaMock;
}

describe("theme resolution and initialization", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.className = "dark";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults to dark when no saved preference and no system preference exist", () => {
    mockColorScheme("none");

    expect(getSavedTheme()).toBeNull();
    expect(getSystemTheme()).toBeNull();
    expect(resolveTheme()).toBe("dark");
  });

  it("uses system light preference when no manual theme is saved", () => {
    mockColorScheme("light");

    expect(getSystemTheme()).toBe("light");
    expect(resolveTheme()).toBe("light");
  });

  it("uses system dark preference when no manual theme is saved", () => {
    mockColorScheme("dark");

    expect(getSystemTheme()).toBe("dark");
    expect(resolveTheme()).toBe("dark");
  });

  it("prioritizes saved manual theme over system preference", () => {
    mockColorScheme("light");
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(resolveTheme()).toBe("dark");

    mockColorScheme("dark");
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    expect(resolveTheme()).toBe("light");
  });

  it("ignores invalid localStorage values and falls back to system or dark default", () => {
    mockColorScheme("light");
    window.localStorage.setItem(THEME_STORAGE_KEY, "unexpected");
    expect(getSavedTheme()).toBeNull();
    expect(resolveTheme()).toBe("light");

    mockColorScheme("none");
    expect(resolveTheme()).toBe("dark");
  });

  it("applies exclusive dark/light classes and clears legacy theme-light class", () => {
    document.documentElement.className = "dark theme-light";
    applyTheme("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("theme-light")).toBe(false);

    applyTheme("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("light")).toBe(false);
  });

  it("stores override when differing from system and clears it when returning to system theme", () => {
    mockColorScheme("dark");

    persistThemeChoice("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    persistThemeChoice("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("persists choice normally when system has no preference", () => {
    mockColorScheme("none");

    persistThemeChoice("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    persistThemeChoice("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  });

  describe("THEME_INIT_SCRIPT", () => {
    const runInitScript = () => {
      window.eval(THEME_INIT_SCRIPT);
    };

    it("applies light class before paint when system prefers light", () => {
      mockColorScheme("light");
      document.documentElement.className = "dark";

      runInitScript();

      expect(document.documentElement.classList.contains("light")).toBe(true);
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });

    it("keeps dark default when system has no preference", () => {
      mockColorScheme("none");
      document.documentElement.className = "dark";

      runInitScript();

      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.classList.contains("light")).toBe(false);
    });

    it("respects saved dark override even when system prefers light", () => {
      mockColorScheme("light");
      window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
      document.documentElement.className = "light";

      runInitScript();

      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.classList.contains("light")).toBe(false);
    });

    it("still applies system theme if localStorage access throws", () => {
      mockColorScheme("light");
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new DOMException("Blocked", "SecurityError");
      });
      document.documentElement.className = "dark";

      runInitScript();

      expect(document.documentElement.classList.contains("light")).toBe(true);
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });
  });
});
