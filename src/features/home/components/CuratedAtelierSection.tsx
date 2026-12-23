"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/orders";
import {
  ATELIER_CATEGORY_SLUGS,
  type AtelierCategorySlug,
} from "@/lib/categories";

export interface AtelierProduct {
  id: string;
  name: string;
  slug: string;
  price: number;
  compareAtPrice?: number;
  material?: string;
  images: Array<{
    url: string;
    alt: string;
    isMain: boolean;
  }>;
  category: {
    name: string;
    slug: string;
  };
  isSample?: boolean;
}

interface AtelierSectionMeta {
  slug: AtelierCategorySlug;
  label: string;
  fallbackImage: string;
}

const ATELIER_SECTIONS: AtelierSectionMeta[] = [
  {
    slug: "collares",
    label: "Collares",
    fallbackImage: "/atelier/collar-solitario.jpg",
  },
  {
    slug: "dijes",
    label: "Dijes",
    fallbackImage: "/atelier/dije-sol.jpg",
  },
  {
    slug: "aros",
    label: "Aros",
    fallbackImage: "/atelier/aros-argolla.jpg",
  },
];

// Piezas editoriales de muestra usadas solo para completar espacios libres hasta llegar a 7 piezas.
// Cada artículo real agregado en /admin/new-product reemplaza automáticamente a las muestras.
const SAMPLE_PRODUCTS: Record<AtelierCategorySlug, AtelierProduct[]> = {
  collares: [
    {
      id: "sample-collar-solitario",
      name: "Collar Solitario",
      slug: "",
      price: 128000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/collar-solitario.jpg",
          alt: "Collar Solitario",
          isMain: true,
        },
      ],
      category: { name: "Collares", slug: "collares" },
      isSample: true,
    },
    {
      id: "sample-collar-luna",
      name: "Collar Luna",
      slug: "",
      price: 89000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/collar-luna.jpg",
          alt: "Collar Luna",
          isMain: true,
        },
      ],
      category: { name: "Collares", slug: "collares" },
      isSample: true,
    },
    {
      id: "sample-collar-orbita",
      name: "Collar Órbita",
      slug: "",
      price: 76000,
      material: "Oro 18k",
      images: [
        {
          url: "/categories/collares-marble.jpg",
          alt: "Collar Órbita",
          isMain: true,
        },
      ],
      category: { name: "Collares", slug: "collares" },
      isSample: true,
    },
    {
      id: "sample-collar-aura",
      name: "Collar Aura",
      slug: "",
      price: 64000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/dije-sol.jpg",
          alt: "Collar Aura",
          isMain: true,
        },
      ],
      category: { name: "Collares", slug: "collares" },
      isSample: true,
    },
    {
      id: "sample-collar-eter",
      name: "Collar Éter",
      slug: "",
      price: 95000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/dije-estrella.jpg",
          alt: "Collar Éter",
          isMain: true,
        },
      ],
      category: { name: "Collares", slug: "collares" },
      isSample: true,
    },
  ],
  dijes: [
    {
      id: "sample-dije-sol",
      name: "Dije Sol Radiante",
      slug: "",
      price: 68000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/dije-sol.jpg",
          alt: "Dije Sol Radiante",
          isMain: true,
        },
      ],
      category: { name: "Dijes", slug: "dijes" },
      isSample: true,
    },
    {
      id: "sample-dije-estrella",
      name: "Dije Estrella Polar",
      slug: "",
      price: 84000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/dije-estrella.jpg",
          alt: "Dije Estrella Polar",
          isMain: true,
        },
      ],
      category: { name: "Dijes", slug: "dijes" },
      isSample: true,
    },
    {
      id: "sample-dije-medallon",
      name: "Dije Medallón",
      slug: "",
      price: 59000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/collar-solitario.jpg",
          alt: "Dije Medallón",
          isMain: true,
        },
      ],
      category: { name: "Dijes", slug: "dijes" },
      isSample: true,
    },
    {
      id: "sample-dije-luna",
      name: "Dije Media Luna",
      slug: "",
      price: 52000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/collar-luna.jpg",
          alt: "Dije Media Luna",
          isMain: true,
        },
      ],
      category: { name: "Dijes", slug: "dijes" },
      isSample: true,
    },
    {
      id: "sample-dije-circulo",
      name: "Dije Círculo",
      slug: "",
      price: 49000,
      material: "Plata 925",
      images: [
        {
          url: "/categories/collares-marble.jpg",
          alt: "Dije Círculo",
          isMain: true,
        },
      ],
      category: { name: "Dijes", slug: "dijes" },
      isSample: true,
    },
  ],
  aros: [
    {
      id: "sample-aros-argolla",
      name: "Aros Argolla Clásica",
      slug: "",
      price: 72000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/aros-argolla.jpg",
          alt: "Aros Argolla Clásica",
          isMain: true,
        },
      ],
      category: { name: "Aros", slug: "aros" },
      isSample: true,
    },
    {
      id: "sample-aros-perla",
      name: "Aros Perla Bar",
      slug: "",
      price: 64000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/aros-perla.jpg",
          alt: "Aros Perla Bar",
          isMain: true,
        },
      ],
      category: { name: "Aros", slug: "aros" },
      isSample: true,
    },
    {
      id: "sample-aros-escultura",
      name: "Aros Escultura",
      slug: "",
      price: 58000,
      material: "Plata 925",
      images: [
        {
          url: "/categories/aros-marble.jpg",
          alt: "Aros Escultura",
          isMain: true,
        },
      ],
      category: { name: "Aros", slug: "aros" },
      isSample: true,
    },
    {
      id: "sample-aros-destello",
      name: "Aros Destello",
      slug: "",
      price: 79000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/dije-estrella.jpg",
          alt: "Aros Destello",
          isMain: true,
        },
      ],
      category: { name: "Aros", slug: "aros" },
      isSample: true,
    },
    {
      id: "sample-aros-sol",
      name: "Aros Sol Medalla",
      slug: "",
      price: 61000,
      material: "Oro 18k",
      images: [
        {
          url: "/atelier/dije-sol.jpg",
          alt: "Aros Sol Medalla",
          isMain: true,
        },
      ],
      category: { name: "Aros", slug: "aros" },
      isSample: true,
    },
  ],
};

interface CategoryBucket {
  products: AtelierProduct[];
  total: number;
}

type AtelierCatalog = Record<AtelierCategorySlug, CategoryBucket>;

const EMPTY_CATALOG: AtelierCatalog = {
  collares: { products: [], total: 0 },
  dijes: { products: [], total: 0 },
  aros: { products: [], total: 0 },
};

const MAX_DISPLAY_ITEMS = 7; // 1 hero + 6 miniaturas en grilla 3×2

function getProductImages(product: AtelierProduct, fallback: string) {
  const valid = (product.images || []).filter(
    (img) => typeof img?.url === "string" && img.url.trim().length > 0
  );
  if (valid.length === 0) {
    return { primary: fallback, secondary: null as string | null };
  }
  const main = valid.find((img) => img.isMain) ?? valid[0];
  const secondary = valid.find((img) => img.url !== main.url)?.url ?? null;
  return { primary: main.url, secondary };
}

function getProductHref(product: AtelierProduct, slug: AtelierCategorySlug) {
  if (!product.isSample && product.slug) {
    return `/producto/${product.slug}`;
  }
  return `/coleccion?categoria=${slug}`;
}

interface CuratedAtelierSectionProps {
  className?: string;
}

export function CuratedAtelierSection({
  className,
}: CuratedAtelierSectionProps) {
  const [activeTab, setActiveTab] = useState<AtelierCategorySlug>("collares");
  const [catalog, setCatalog] = useState<AtelierCatalog>(EMPTY_CATALOG);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();

    async function fetchCategory(
      slug: AtelierCategorySlug
    ): Promise<CategoryBucket> {
      try {
        const res = await fetch(
          `/api/products?category=${encodeURIComponent(slug)}&sort=newest&limit=${MAX_DISPLAY_ITEMS}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!res.ok) return { products: [], total: 0 };
        const data = await res.json();
        const products: AtelierProduct[] = Array.isArray(data?.products)
          ? data.products
          : [];
        const total =
          typeof data?.total === "number" ? data.total : products.length;

        if (slug === "dijes" && products.length === 0) {
          const fallbackRes = await fetch(
            `/api/products?tags=dije,dijes&sort=newest&limit=${MAX_DISPLAY_ITEMS}`,
            { cache: "no-store", signal: controller.signal }
          );
          if (fallbackRes.ok) {
            const fallbackData = await fallbackRes.json();
            const fallbackProducts: AtelierProduct[] = Array.isArray(
              fallbackData?.products
            )
              ? fallbackData.products
              : [];
            if (fallbackProducts.length > 0) {
              return {
                products: fallbackProducts,
                total:
                  typeof fallbackData?.total === "number"
                    ? fallbackData.total
                    : fallbackProducts.length,
              };
            }
          }
        }

        return { products, total };
      } catch {
        return { products: [], total: 0 };
      }
    }

    async function loadAtelier() {
      setLoading(true);
      const [collares, dijes, aros] = await Promise.all(
        ATELIER_CATEGORY_SLUGS.map((slug) => fetchCategory(slug))
      );
      if (!mounted) return;
      setCatalog({ collares, dijes, aros });
      setLoading(false);
    }

    void loadAtelier();
    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  const currentMeta =
    ATELIER_SECTIONS.find((section) => section.slug === activeTab) ??
    ATELIER_SECTIONS[0];
  const currentBucket = catalog[activeTab];
  const realProducts = currentBucket.products;

  const samplesNeeded = Math.max(0, MAX_DISPLAY_ITEMS - realProducts.length);
  const displayProducts: AtelierProduct[] = [
    ...realProducts.slice(0, MAX_DISPLAY_ITEMS),
    ...SAMPLE_PRODUCTS[activeTab].slice(0, samplesNeeded),
  ];

  const heroProduct = displayProducts[0];
  const gridProducts = displayProducts.slice(1, MAX_DISPLAY_ITEMS);
  const emptyRightSlots = Math.max(0, 6 - gridProducts.length);

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex =
      (index + delta + ATELIER_SECTIONS.length) % ATELIER_SECTIONS.length;
    setActiveTab(ATELIER_SECTIONS[nextIndex].slug);
  };

  return (
    <section
      id="atelier-joyas"
      aria-label="Collares, Dijes y Aros"
      className={cn("w-full py-12 md:py-16 bg-transparent", className)}
    >
      <div className="w-full max-w-[1520px] mx-auto px-4 sm:px-8 lg:px-12">
        {/* Sculptural full-width typographic tabs (sin títulos redundantes ni recuadro) */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 mb-7 border-b border-border/40">
          <div
            role="tablist"
            aria-label="Categorías de joyería"
            className="flex items-baseline gap-6 sm:gap-10 overflow-x-auto pb-1 sm:pb-0"
          >
            {ATELIER_SECTIONS.map((section, idx) => {
              const isActive = section.slug === activeTab;

              return (
                <button
                  key={section.slug}
                  id={`atelier-tab-${section.slug}`}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  aria-controls={`atelier-panel-${section.slug}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveTab(section.slug)}
                  onKeyDown={(event) => handleTabKeyDown(event, idx)}
                  className={cn(
                    "relative pb-2.5 font-serif text-2xl sm:text-3xl lg:text-[2.35rem] font-light tracking-tight transition-colors duration-200 cursor-pointer whitespace-nowrap",
                    isActive
                      ? "text-foreground"
                      : "text-foreground/30 hover:text-foreground/65"
                  )}
                >
                  <span>{section.label}</span>
                  {isActive && (
                    <motion.span
                      layoutId="atelier-tab-underline"
                      transition={{
                        type: "spring",
                        stiffness: 420,
                        damping: 34,
                      }}
                      className="absolute inset-x-0 bottom-0 h-[1.5px] bg-gold-500"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-5 text-xs sm:text-sm font-sans">
            {!loading && currentBucket.total > 0 && (
              <span className="text-muted-foreground tabular-nums">
                {currentBucket.total}{" "}
                {currentBucket.total === 1 ? "pieza" : "piezas"}
              </span>
            )}
            <Link
              href={`/coleccion?categoria=${currentMeta.slug}`}
              className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.18em] font-medium text-gold-600 dark:text-gold-400 hover:text-gold-700 dark:hover:text-gold-300 transition-colors group whitespace-nowrap"
            >
              <span>Ver todo {currentMeta.label}</span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>

        {/* Open Full-Width Editorial Gallery (sin bordes ni contenedores cerrados) */}
        <div
          id={`atelier-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`atelier-tab-${activeTab}`}
        >
          {loading ? (
            <div
              className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 animate-pulse"
              aria-busy="true"
              aria-label="Cargando colección"
            >
              <div className="lg:col-span-4 min-h-[320px] lg:min-h-[410px] rounded-lg bg-muted/40" />
              <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-5">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="space-y-2.5">
                    <div className="aspect-[4/3] rounded-lg bg-muted/35" />
                    <div className="h-3.5 w-2/3 rounded bg-muted/35" />
                    <div className="h-3 w-1/3 rounded bg-muted/25" />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.24, ease: "easeOut" }}
                className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-stretch"
              >
                {/* Left Focal Portrait Piece */}
                {heroProduct &&
                  (() => {
                    const heroImgs = getProductImages(
                      heroProduct,
                      currentMeta.fallbackImage
                    );
                    const hasDiscount =
                      typeof heroProduct.compareAtPrice === "number" &&
                      heroProduct.compareAtPrice > heroProduct.price;

                    return (
                      <Link
                        href={getProductHref(heroProduct, activeTab)}
                        className="lg:col-span-4 group relative min-h-[320px] sm:min-h-[380px] lg:min-h-[410px] lg:h-full rounded-lg overflow-hidden flex flex-col justify-end bg-black/25"
                      >
                        <Image
                          src={heroImgs.primary}
                          alt={heroProduct.name}
                          fill
                          sizes="(max-width: 1024px) 100vw, 34vw"
                          className="object-cover object-center transition-transform duration-700 ease-out group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent pointer-events-none" />

                        <div className="relative z-10 p-5 sm:p-6 flex items-end justify-between gap-3">
                          <div className="min-w-0">
                            {heroProduct.material && (
                              <span className="inline-block mb-2 text-[10px] uppercase tracking-[0.22em] text-gold-300 font-medium">
                                {heroProduct.material}
                              </span>
                            )}
                            <h3 className="text-xl sm:text-2xl font-serif font-light text-white leading-snug truncate">
                              {heroProduct.name}
                            </h3>
                            <div className="flex items-baseline gap-2 mt-1">
                              <span className="text-sm text-white/85 font-sans tabular-nums">
                                {formatCurrency(heroProduct.price)}
                              </span>
                              {hasDiscount && heroProduct.compareAtPrice && (
                                <span className="text-xs text-white/45 line-through font-sans tabular-nums">
                                  {formatCurrency(heroProduct.compareAtPrice)}
                                </span>
                              )}
                            </div>
                          </div>

                          <span className="inline-flex items-center gap-1 text-xs uppercase tracking-[0.16em] font-medium text-gold-300 group-hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b border-gold-400/50 group-hover:border-white">
                            Ver pieza
                            <ArrowUpRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                          </span>
                        </div>
                      </Link>
                    );
                  })()}

                {/* Right Open Lookbook Grid (3×2 compact frameless photos) */}
                <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-5 sm:gap-x-5 sm:gap-y-6 content-between">
                  {gridProducts.map((product) => {
                    const imgs = getProductImages(
                      product,
                      currentMeta.fallbackImage
                    );
                    const hasDiscount =
                      typeof product.compareAtPrice === "number" &&
                      product.compareAtPrice > product.price;

                    return (
                      <Link
                        key={product.id}
                        href={getProductHref(product, activeTab)}
                        className="group flex flex-col"
                      >
                        <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-black/20">
                          <Image
                            src={imgs.primary}
                            alt={product.name}
                            fill
                            sizes="(max-width: 640px) 48vw, (max-width: 1024px) 30vw, 21vw"
                            className={cn(
                              "object-cover object-center transition-all duration-500 ease-out group-hover:scale-105",
                              imgs.secondary && "group-hover:opacity-0"
                            )}
                          />
                          {imgs.secondary && (
                            <Image
                              src={imgs.secondary}
                              alt={`${product.name} vista alternativa`}
                              fill
                              sizes="(max-width: 640px) 48vw, (max-width: 1024px) 30vw, 21vw"
                              className="object-cover object-center opacity-0 transition-all duration-500 ease-out group-hover:opacity-100 group-hover:scale-105"
                            />
                          )}
                        </div>

                        <div className="pt-2.5 flex items-baseline justify-between gap-2">
                          <h4 className="text-[13px] sm:text-sm font-sans font-normal text-foreground truncate group-hover:text-gold-600 dark:group-hover:text-gold-300 transition-colors">
                            {product.name}
                          </h4>
                          <div className="flex items-baseline gap-1.5 shrink-0">
                            <span className="text-xs sm:text-[13px] text-muted-foreground font-sans tabular-nums">
                              {formatCurrency(product.price)}
                            </span>
                            {hasDiscount && product.compareAtPrice && (
                              <span className="text-[11px] text-muted-foreground/55 line-through hidden xl:inline tabular-nums">
                                {formatCurrency(product.compareAtPrice)}
                              </span>
                            )}
                          </div>
                        </div>
                      </Link>
                    );
                  })}

                  {/* Minimal open-canvas link filling any remaining slots cleanly */}
                  {emptyRightSlots > 0 && (
                    <Link
                      href={`/coleccion?categoria=${currentMeta.slug}`}
                      className={cn(
                        "group flex flex-col justify-between rounded-lg p-5 sm:p-6 bg-foreground/[0.03] hover:bg-foreground/[0.06] transition-colors min-h-[150px]",
                        emptyRightSlots >= 2 && "col-span-2"
                      )}
                    >
                      <span className="text-[11px] uppercase tracking-[0.22em] text-gold-600 dark:text-gold-400 font-medium">
                        Catálogo completo
                      </span>
                      <div className="mt-6 flex items-end justify-between gap-4">
                        <span className="font-serif text-xl sm:text-2xl font-light text-foreground leading-snug">
                          Explorar todos los {currentMeta.label.toLowerCase()}
                        </span>
                        <ArrowRight className="w-5 h-5 text-gold-500 shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
                      </div>
                    </Link>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </section>
  );
}
