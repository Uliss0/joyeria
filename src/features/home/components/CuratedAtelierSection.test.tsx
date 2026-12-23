// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { CuratedAtelierSection } from "./CuratedAtelierSection";

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    className,
  }: {
    src: string;
    alt: string;
    className?: string;
  }) => <img src={src} alt={alt} className={className} />,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, className }: { children?: ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
    span: ({ children, className }: { children?: ReactNode; className?: string }) => (
      <span className={className}>{children}</span>
    ),
  },
}));

function makeProduct(
  id: string,
  name: string,
  slug: string,
  categorySlug: string,
  categoryName: string,
  price: number
) {
  return {
    id,
    name,
    slug,
    price,
    compareAtPrice: price,
    material: "Plata 925",
    images: [{ url: `https://example.com/${slug}.jpg`, alt: name, isMain: true }],
    category: { slug: categorySlug, name: categoryName },
  };
}

function jsonResponse(payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("CuratedAtelierSection", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders open full-width Collares, Dijes and Aros tabs without redundant titles and fills up to 7 items", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("category=collares")) {
        return jsonResponse({
          total: 2,
          products: [
            makeProduct("c1", "Collar Tear", "collar-tear", "collares", "Collares", 100000),
            makeProduct("c2", "Collar Tear 2", "collar-tear-2", "collares", "Collares", 110000),
          ],
        });
      }
      if (url.includes("category=dijes")) {
        return jsonResponse({
          total: 1,
          products: [
            makeProduct("d1", "Dije Cruz Minimal", "dije-cruz-minimal", "dijes", "Dijes", 29000),
          ],
        });
      }
      if (url.includes("category=aros")) {
        return jsonResponse({ total: 0, products: [] });
      }
      return jsonResponse({ total: 0, products: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CuratedAtelierSection />);

    expect(screen.queryByText(/colección de autor/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/atelier curado/i)).not.toBeInTheDocument();

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Collares",
      "Dijes",
      "Aros",
    ]);

    await waitFor(() => {
      expect(screen.getByText("Collar Tear")).toBeInTheDocument();
      expect(screen.getByText("Collar Tear 2")).toBeInTheDocument();
      expect(screen.getByText("Collar Solitario")).toBeInTheDocument();
      expect(screen.getByText("Collar Éter")).toBeInTheDocument();
      expect(screen.getByText("2 piezas")).toBeInTheDocument();
    });

    expect(screen.getByText("Collar Tear").closest("a")).toHaveAttribute(
      "href",
      "/producto/collar-tear"
    );
    expect(screen.getByText("Collar Solitario").closest("a")).toHaveAttribute(
      "href",
      "/coleccion?categoria=collares"
    );

    fireEvent.click(screen.getByRole("tab", { name: "Dijes" }));
    await waitFor(() => {
      expect(screen.getByText("Dije Cruz Minimal")).toBeInTheDocument();
      expect(screen.getByText("1 pieza")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: "Aros" }));
    await waitFor(() => {
      expect(screen.getByText("Aros Argolla Clásica")).toBeInTheDocument();
    });
  });

  it("displays 7 real products with zero samples when a category has 7+ real items", async () => {
    const sevenCollares = Array.from({ length: 7 }, (_, i) =>
      makeProduct(
        `c-${i + 1}`,
        `Collar Real ${i + 1}`,
        `collar-real-${i + 1}`,
        "collares",
        "Collares",
        50000 + i * 5000
      )
    );
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("category=collares")) {
        return jsonResponse({ total: 18, products: sevenCollares });
      }
      return jsonResponse({ total: 0, products: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CuratedAtelierSection />);

    await waitFor(() => {
      expect(screen.getByText("Collar Real 1")).toBeInTheDocument();
      expect(screen.getByText("Collar Real 7")).toBeInTheDocument();
      expect(screen.getByText("18 piezas")).toBeInTheDocument();
    });

    expect(screen.queryByText("Collar Solitario")).not.toBeInTheDocument();
  });
});
