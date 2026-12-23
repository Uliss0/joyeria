"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, ShieldCheck, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ProductCarousel } from "@/shared/components/ProductCarousel";
import { cn } from "@/lib/utils";

interface Product {
  id: string;
  name: string;
  slug: string;
  price: number;
  compareAtPrice?: number;
  description?: string;
  shortDescription?: string;
  material?: string;
  gender?: string;
  images: Array<{
    url: string;
    alt: string;
    isMain: boolean;
  }>;
  category: {
    name: string;
    slug: string;
  };
  tags?: Array<{
    name: string;
    color?: string;
  }>;
  isFeatured?: boolean;
}

interface WatchesSectionProps {
  className?: string;
}

const FALLBACK_WATCH: Product = {
  id: "editorial-watch-1",
  name: "Colección de Relojería MOKSHA",
  slug: "",
  price: 0,
  material: "Acero Noble & Acabados Seleccionados",
  shortDescription:
    "Relojes elegidos por su sobriedad, precisión y presencia atemporal. Descubrí las piezas disponibles en nuestro catálogo.",
  images: [
    {
      url: "/reloj-cronografo.jpg",
      alt: "Relojería MOKSHA",
      isMain: true,
    },
  ],
  category: { name: "Relojes", slug: "relojes" },
  tags: [{ name: "Selección MOKSHA" }],
};

export function WatchesSection({ className }: WatchesSectionProps) {
  const [watchProducts, setWatchProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeImageIdx, setActiveImageIdx] = useState(0);

  useEffect(() => {
    let mounted = true;

    async function fetchWatches() {
      try {
        setLoading(true);
        const res = await fetch("/api/products?category=relojes&limit=12");
        if (res.ok) {
          const data = await res.json();
          if (mounted && data?.products && data.products.length > 0) {
            setWatchProducts(data.products);
            setActiveImageIdx(0);
            return;
          }
        }
      } catch (err) {
        console.error("Error fetching watch products:", err);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void fetchWatches();
    return () => {
      mounted = false;
    };
  }, []);

  const hasRealWatches = watchProducts.length > 0;
  const featuredWatch =
    watchProducts.find((item) => item.isFeatured) ||
    watchProducts[0] ||
    FALLBACK_WATCH;

  const validImages = (featuredWatch.images || []).filter(
    (img) => typeof img?.url === "string" && img.url.trim().length > 0
  );
  const safeIdx = activeImageIdx < validImages.length ? activeImageIdx : 0;
  const watchImageUrl = validImages[safeIdx]?.url || "/reloj-cronografo.jpg";

  const hasDiscount =
    typeof featuredWatch.compareAtPrice === "number" &&
    featuredWatch.compareAtPrice > featuredWatch.price;

  const cleanTags = (featuredWatch.tags || [])
    .map((tag) => tag.name?.trim())
    .filter((name): name is string => Boolean(name))
    .slice(0, 3);

  const specItems: Array<{ label: string; value: string }> = [
    ...(featuredWatch.material
      ? [{ label: "Material / Acabado", value: featuredWatch.material }]
      : []),
    ...(featuredWatch.gender
      ? [{ label: "Estilo", value: featuredWatch.gender }]
      : []),
    ...(cleanTags.length > 0
      ? [{ label: "Detalles", value: cleanTags.join(" · ") }]
      : []),
    { label: "Categoría", value: featuredWatch.category?.name || "Relojes" },
  ].slice(0, 4);

  return (
    <section
      id="relojeria"
      className={cn(
        "watches-section text-foreground py-20 md:py-28 overflow-hidden",
        className
      )}
    >
      {/* Decorative fine architectural lines */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.03] dark:opacity-[0.04]">
        <div
          className="w-full h-full"
          style={{
            backgroundImage:
              "linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)",
            backgroundSize: "60px 60px",
          }}
        />
      </div>

      <div className="container relative z-10 mx-auto px-4 md:px-6">
        {/* Header - Subtle & Professional status */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 md:mb-14 gap-6 border-b border-border/50 pb-8">
          <div className="max-w-2xl">
            <motion.h2
              initial={{ opacity: 0, y: 15 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="text-3xl md:text-5xl font-serif font-light text-foreground leading-tight"
            >
              Relojería de Vanguardia
            </motion.h2>

            <motion.p
              initial={{ opacity: 0, y: 15 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="text-sm md:text-base text-muted-foreground font-sans mt-3 leading-relaxed"
            >
              Piezas sobrias de alta manufactura donde la precisión se encuentra
              con la distinción atemporal.
            </motion.p>
          </div>

          <motion.div
            initial={{ opacity: 0, x: 15 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="flex-shrink-0"
          >
            <Link href="/coleccion?categoria=relojes">
              <Button
                variant="outline"
                className="border-border text-foreground hover:bg-muted hover:text-foreground transition-all cursor-pointer font-sans text-sm tracking-wide"
              >
                Ver Catálogo de Relojes
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </Link>
          </motion.div>
        </div>

        {/* Featured Watch Showcase */}
        {loading ? (
          <div className="watch-showcase-card rounded-3xl overflow-hidden p-6 md:p-10 shadow-2xl animate-pulse">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 aspect-square sm:aspect-[4/3] rounded-2xl bg-muted/60" />
              <div className="lg:col-span-6 space-y-5">
                <div className="h-3 w-32 rounded bg-muted/60" />
                <div className="h-9 w-3/4 rounded bg-muted/60" />
                <div className="h-16 w-full rounded bg-muted/50" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-16 rounded-xl bg-muted/50" />
                  <div className="h-16 rounded-xl bg-muted/50" />
                </div>
                <div className="h-11 w-48 rounded-lg bg-muted/60" />
              </div>
            </div>
          </div>
        ) : (
          <div className="watch-showcase-card rounded-3xl overflow-hidden p-6 md:p-10 shadow-2xl">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              {/* Watch imagery */}
              <div className="lg:col-span-6 space-y-3">
                <div className="relative aspect-square sm:aspect-[4/3] rounded-2xl overflow-hidden border border-border/50 group bg-card">
                  <Image
                    src={watchImageUrl}
                    alt={featuredWatch.name}
                    fill
                    className="object-cover object-center transition-transform duration-700 ease-out group-hover:scale-105"
                    sizes="(max-width: 1024px) 100vw, 50vw"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none" />

                  <div className="absolute top-4 left-4 flex flex-wrap gap-2">
                    <Badge className="bg-black/75 text-white border border-white/15 text-xs">
                      Destacado
                    </Badge>
                    {cleanTags[0] && (
                      <Badge className="bg-gold-600 text-white text-xs border-0">
                        {cleanTags[0]}
                      </Badge>
                    )}
                  </div>
                </div>

                {validImages.length > 1 && (
                  <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                    {validImages.slice(0, 4).map((img, idx) => (
                      <button
                        key={`${img.url}-${idx}`}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        aria-label={`Ver imagen ${idx + 1} de ${featuredWatch.name}`}
                        className={cn(
                          "relative w-16 h-16 rounded-xl overflow-hidden border transition-all flex-shrink-0 cursor-pointer",
                          safeIdx === idx
                            ? "border-gold-500 ring-1 ring-gold-500/40"
                            : "border-border/60 opacity-70 hover:opacity-100"
                        )}
                      >
                        <Image
                          src={img.url}
                          alt={img.alt || featuredWatch.name}
                          fill
                          sizes="64px"
                          className="object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Specs & actions */}
              <div className="lg:col-span-6 space-y-6">
                <div>
                  <p className="text-xs uppercase tracking-[0.25em] text-gold-600 dark:text-gold-400 font-semibold mb-2">
                    Selección de Relojería
                  </p>
                  <h3 className="text-2xl md:text-3xl lg:text-4xl font-serif text-foreground font-light mb-3">
                    {featuredWatch.name}
                  </h3>
                  {(featuredWatch.shortDescription ||
                    featuredWatch.description) && (
                    <p className="text-sm md:text-base text-muted-foreground font-sans leading-relaxed line-clamp-4">
                      {featuredWatch.shortDescription ||
                        featuredWatch.description}
                    </p>
                  )}
                </div>

                {/* Real product details */}
                {specItems.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs md:text-sm pt-2 pb-4 border-y border-border/60">
                    {specItems.map((spec) => (
                      <div
                        key={spec.label}
                        className="watch-spec-box p-3.5 rounded-xl"
                      >
                        <span className="text-muted-foreground block text-xs mb-0.5">
                          {spec.label}
                        </span>
                        <span className="text-foreground font-medium">
                          {spec.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Reassurance micro-row */}
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground font-sans">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-gold-500" />
                    Asesoramiento personalizado
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-gold-500" />
                    Envíos a todo el país
                  </span>
                </div>

                {/* Price & Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
                  {hasRealWatches && featuredWatch.price > 0 && (
                    <div>
                      <span className="text-2xl md:text-3xl font-serif font-semibold text-foreground">
                        ${featuredWatch.price.toLocaleString("es-AR")}
                      </span>
                      {hasDiscount && featuredWatch.compareAtPrice && (
                        <span className="text-sm text-muted-foreground line-through ml-2 font-sans">
                          ${featuredWatch.compareAtPrice.toLocaleString("es-AR")}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
                    {hasRealWatches && featuredWatch.slug && (
                      <Link
                        href={`/producto/${featuredWatch.slug}`}
                        className="flex-1 sm:flex-initial"
                      >
                        <Button className="w-full btn-gold text-white font-medium shadow-md cursor-pointer">
                          Ver Pieza
                        </Button>
                      </Link>
                    )}
                    <Link
                      href="/coleccion?categoria=relojes"
                      className="flex-1 sm:flex-initial"
                    >
                      <Button
                        variant={hasRealWatches ? "outline" : "default"}
                        className={cn(
                          "w-full cursor-pointer",
                          hasRealWatches
                            ? "border-border text-foreground hover:bg-muted"
                            : "btn-gold text-white font-medium shadow-md"
                        )}
                      >
                        Ver Todos los Relojes
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Carousel of Watch Products */}
        {watchProducts.length > 0 && (
          <div className="mt-16 md:mt-20 pt-8 border-t border-border/50">
            <ProductCarousel
              title="Catálogo de Relojería"
              subtitle="Explora nuestra selección de relojes. Encuentra tu estilo."
              products={watchProducts}
              loading={loading}
              className="py-6"
            />
          </div>
        )}

        {/* Quick filter shortcut tags */}
        <div className="mt-10 flex flex-wrap items-center justify-center gap-2.5 text-xs text-muted-foreground">
          <span className="mr-1">Filtrar directamente:</span>
          <Link
            href="/coleccion?categoria=relojes&tematica=automatico"
            className="px-3 py-1.5 rounded-full border border-border hover:border-gold-500/60 hover:text-foreground transition-colors bg-card/60"
          >
            Relojes Automáticos
          </Link>
          <Link
            href="/coleccion?categoria=relojes&tematica=cronografo"
            className="px-3 py-1.5 rounded-full border border-border hover:border-gold-500/60 hover:text-foreground transition-colors bg-card/60"
          >
            Cronógrafos
          </Link>
          <Link
            href="/coleccion?categoria=relojes&tematica=malla-milanesa"
            className="px-3 py-1.5 rounded-full border border-border hover:border-gold-500/60 hover:text-foreground transition-colors bg-card/60"
          >
            Malla Milanesa
          </Link>
          <Link
            href="/coleccion?categoria=relojes&tematica=suizo"
            className="px-3 py-1.5 rounded-full border border-border hover:border-gold-500/60 hover:text-foreground transition-colors bg-card/60"
          >
            Maquinaria Suiza
          </Link>
        </div>
      </div>
    </section>
  );
}
