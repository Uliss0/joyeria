"use client";

import { useMemo, useState } from "react";
import {
  Heart,
  Minus,
  Plus,
  ShoppingCart,
  Truck,
  Shield,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/shared/components/IconButton";
import { useCartAddItem, useCartOpenCart } from "@/shared/store/cartStore";
import { cn } from "@/lib/utils";
import { useSession } from "next-auth/react";
import Image from "next/image";
import Link from "next/link";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import {
  useFavoritesAddFavorite,
  useFavoritesItems,
  useFavoritesRemoveFavorite,
} from "@/shared/store/favoritesStore";

interface ProductVariant {
  id: string;
  name: string;
  value: string;
  price?: number;
  stock?: number;
}

interface ProductImage {
  url: string;
  alt: string;
  isMain?: boolean;
}

interface ProductCategory {
  name: string;
  slug: string;
}

interface ProductInfoProps {
  id: string;
  name: string;
  slug: string;
  price: number;
  compareAtPrice?: number;
  description?: string;
  shortDescription?: string;
  sku?: string;
  variants?: ProductVariant[];
  material?: string;
  careInstructions?: string;
  stock: number;
  isFeatured?: boolean;
  isNew?: boolean;
  tags?: Array<{
    name: string;
    color?: string;
  }>;
  images?: ProductImage[];
  category?: ProductCategory;
  onAddToCart: (
    productId: string,
    quantity: number,
    selectedVariants: Record<string, string>,
  ) => void;
  className?: string;
}

export function ProductInfo({
  id,
  name,
  slug,
  price,
  compareAtPrice,
  description,
  shortDescription,
  sku,
  variants = [],
  material,
  careInstructions,
  stock,
  isFeatured,
  isNew,
  tags,
  images,
  category,
  onAddToCart,
  className,
}: ProductInfoProps) {
  const [quantity, setQuantity] = useState(1);
  const [selectedVariants, setSelectedVariants] = useState<
    Record<string, string>
  >({});
  const [isRingTableOpen, setIsRingTableOpen] = useState(false);
  const addItem = useCartAddItem();
  const openCart = useCartOpenCart();
  const { data: session, status } = useSession();
  const favorites = useFavoritesItems();
  const addFavorite = useFavoritesAddFavorite();
  const removeFavorite = useFavoritesRemoveFavorite();
  const isWishlisted = favorites.some((favorite) => favorite.id === id);
  const normalizedImages = (images || []).map((image) => ({
    url: image.url,
    alt: image.alt || name,
    isMain: Boolean(image.isMain),
  }));
  const mainImageUrl =
    normalizedImages.find((image) => image.isMain)?.url ||
    normalizedImages[0]?.url ||
    "/placeholder-product.jpg";
  const isRingProduct = useMemo(() => {
    if (!category) return false;
    if (category.slug === "anillos") return true;
    return category.name?.toLowerCase().includes("anillo");
  }, [category]);

  // Group variants by name
  const variantGroups = variants.reduce(
    (acc, variant) => {
      if (!acc[variant.name]) {
        acc[variant.name] = [];
      }
      acc[variant.name].push(variant);
      return acc;
    },
    {} as Record<string, ProductVariant[]>,
  );

  const handleVariantChange = (variantName: string, variantValue: string) => {
    setSelectedVariants((prev) => ({
      ...prev,
      [variantName]: variantValue,
    }));
  };

  const handleQuantityChange = (newQuantity: number) => {
    if (newQuantity >= 1 && newQuantity <= stock) {
      setQuantity(newQuantity);
    }
  };

  const handleAddToCart = () => {
    // Check if all required variants are selected
    const requiredVariants = Object.keys(variantGroups);
    const missingVariants = requiredVariants.filter(
      (variantName) => !selectedVariants[variantName],
    );

    if (missingVariants.length > 0) {
      alert(`Por favor selecciona: ${missingVariants.join(", ")}`);
      return;
    }

    // Add to cart using Zustand store
    addItem({
      productId: id,
      name,
      slug,
      price,
      image: mainImageUrl,
      variants: selectedVariants,
      maxStock: stock,
      quantity,
    });

    // Open cart to show feedback
    openCart();

    // Call the original callback if provided
    if (onAddToCart) {
      onAddToCart(id, quantity, selectedVariants);
    }
  };

  const discountPercentage = compareAtPrice
    ? Math.round(((compareAtPrice - price) / compareAtPrice) * 100)
    : 0;

  const isOutOfStock = stock === 0;
  const hasLimitedStock = stock > 0 && stock <= 5;

  return (
    <div className={cn("space-y-6", className)}>
      {/* Header */}
      <div className="space-y-4">
        {/* Badges */}
        <div className="flex items-center space-x-2">
          {isNew && (
            <Badge className="bg-green-600 hover:bg-green-700">Nuevo</Badge>
          )}
          {isFeatured && (
            <Badge className="bg-primary hover:bg-primary/90">Destacado</Badge>
          )}
          {discountPercentage > 0 && (
            <Badge className="bg-red-600 hover:bg-red-700">
              -{discountPercentage}%
            </Badge>
          )}
          {hasLimitedStock && (
            <Badge variant="secondary" className="text-orange-600">
              ¡Últimas {stock} unidades!
            </Badge>
          )}
        </div>

        {/* Title and SKU */}
        <div>
          <h1 className="text-3xl md:text-4xl font-light text-foreground mb-2">
            {name}
          </h1>
          {sku && (
            <p className="text-sm text-muted-foreground/80">SKU: {sku}</p>
          )}
        </div>

        {/* Tags */}
        {tags && tags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <Badge
                key={tag.name}
                variant="secondary"
                className="product-tag-badge text-xs px-2.5 py-1 font-sans rounded-md bg-gold-500/15 text-gold-800 dark:text-gold-300 border border-gold-500/30 font-medium tracking-tight"
                style={
                  tag.color && tag.color !== "#000" && tag.color !== "#000000"
                    ? {
                        backgroundColor: `${tag.color}20`,
                        borderColor: `${tag.color}40`,
                        color: tag.color,
                      }
                    : undefined
                }
              >
                {tag.name}
              </Badge>
            ))}
          </div>
        )}

        {/* Price */}
        <div className="flex items-center space-x-3">
          <span className="text-3xl font-semibold text-foreground">
            ${price.toLocaleString("es-AR")}
          </span>
          {compareAtPrice && (
            <span className="text-xl text-muted-foreground/75 line-through">
              ${compareAtPrice.toLocaleString("es-AR")}
            </span>
          )}
        </div>

        {/* Short Description */}
        {shortDescription && (
          <p className="text-lg text-muted-foreground leading-relaxed">
            {shortDescription}
          </p>
        )}

        {isRingProduct && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsRingTableOpen(true)}
              className="group relative w-24 h-24 rounded-lg border border-border overflow-hidden hover:border-primary transition-colors"
              aria-label="Abrir tabla de talles de anillos"
            >
              <Image
                src="/ring-table.webp"
                alt="Tabla de talles de anillos"
                fill
                className="object-cover transition-transform duration-300 group-hover:scale-105"
                sizes="96px"
              />
            </button>
            <div className="text-sm text-muted-foreground">
              <p className="font-medium text-foreground">Guia de talles</p>
              <p>Click para ver en grande</p>
            </div>
          </div>
        )}
      </div>

      {/* Variants */}
      {Object.entries(variantGroups).map(([variantName, variantOptions]) => (
        <div key={variantName} className="space-y-3">
          <h3 className="font-medium text-foreground">{variantName}</h3>
          <div className="flex flex-wrap gap-2">
            {variantOptions.map((variant) => (
              <button
                key={variant.id}
                onClick={() => handleVariantChange(variantName, variant.value)}
                className={cn(
                  "px-4 py-2 border rounded-lg text-sm font-medium transition-colors",
                  selectedVariants[variantName] === variant.value
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border hover:border-primary/50 text-foreground",
                )}
                disabled={variant.stock === 0}
              >
                {variant.value}
                {variant.stock === 0 && " (Agotado)"}
              </button>
            ))}
          </div>
        </div>
      ))}

      {/* Quantity and Add to Cart */}
      <div className="space-y-4">
        {/* Quantity Selector */}
        <div className="flex items-center space-x-4">
          <span className="font-medium text-foreground">Cantidad:</span>
          <div className="flex items-center border border-border rounded-lg bg-card">
            <button
              onClick={() => handleQuantityChange(quantity - 1)}
              disabled={quantity <= 1}
              className="p-2 hover:bg-muted text-foreground disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              aria-label="Disminuir cantidad"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="px-4 py-2 font-medium min-w-[3rem] text-center text-foreground">
              {quantity}
            </span>
            <button
              onClick={() => handleQuantityChange(quantity + 1)}
              disabled={quantity >= stock}
              className="p-2 hover:bg-muted text-foreground disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              aria-label="Aumentar cantidad"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <span className="text-sm text-muted-foreground/85">
            {stock} disponibles
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex space-x-3">
          <Button
            onClick={handleAddToCart}
            disabled={isOutOfStock}
            className="flex-1 py-3 transition-colors cursor-pointer text-white font-medium"
            style={{ backgroundColor: isOutOfStock ? undefined : "#c19659" }}
            size="lg"
          >
            <ShoppingCart className="w-5 h-5 mr-2" />
            {isOutOfStock ? "Agotado" : "Agregar al carrito"}
          </Button>
          <IconButton
            icon={Heart}
            onClick={() => {
              if (status === "loading") return;
              if (!session?.user) {
                alert("Inicia sesión para guardar favoritos.");
                window.location.href = "/auth/signin";
                return;
              }

              const favoritePayload = {
                id,
                name,
                slug,
                price,
                compareAtPrice,
                images: normalizedImages,
                category: category || { name: "Colección", slug: "coleccion" },
                isFeatured,
                isNew,
                tags,
              };

              if (isWishlisted) {
                removeFavorite(id);
                fetch(`/api/favorites/${id}`, { method: "DELETE" }).catch(
                  () => {
                    addFavorite(favoritePayload);
                  },
                );
              } else {
                addFavorite(favoritePayload);
                fetch("/api/favorites", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ productId: id }),
                }).catch(() => {
                  removeFavorite(id);
                });
              }
            }}
            className={cn(
              "border border-border hover:border-primary/50 text-foreground transition-all",
              isWishlisted &&
                "text-red-500 border-red-200 bg-red-500/5 hover:border-red-300",
            )}
            aria-label="Agregar a favoritos"
          />
        </div>
      </div>

      <Dialog open={isRingTableOpen} onOpenChange={setIsRingTableOpen}>
        <DialogContent className="max-w-4xl w-full h-full max-h-[90vh] p-0">
          <DialogTitle asChild>
            <VisuallyHidden>Tabla de talles de anillos</VisuallyHidden>
          </DialogTitle>
          <div className="relative w-full h-full bg-black">
            <div className="relative w-full h-full">
              <Image
                src="/ring-table.webp"
                alt="Tabla de talles de anillos"
                fill
                className="object-contain"
                sizes="100vw"
                priority
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Trust Indicators */}
      <div className="border-t border-border pt-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="flex items-center space-x-3 text-sm text-muted-foreground">
            <Truck className="w-5 h-5 text-green-600 flex-shrink-0" />
            <Link href="/envios" className="underline underline-offset-4">
              Consultá costos y promociones de envío
            </Link>
          </div>
          <div className="flex items-center space-x-3 text-sm text-muted-foreground">
            <Shield className="w-5 h-5 text-blue-600 flex-shrink-0" />
            <span>Garantía de autenticidad</span>
          </div>
          <div className="flex items-center space-x-3 text-sm text-muted-foreground">
            <RotateCcw className="w-5 h-5 text-orange-600 flex-shrink-0" />
            <span>Devoluciones gratuitas por 30 días</span>
          </div>
        </div>
      </div>

      {/* Additional Information */}
      <div className="border-t border-border pt-6 space-y-4">
        {/* Description */}
        {description && (
          <div>
            <h3 className="font-semibold text-foreground mb-2">Descripción</h3>
            <div
              className="text-muted-foreground leading-relaxed prose prose-sm max-w-none prose-headings:text-foreground prose-a:text-primary"
              dangerouslySetInnerHTML={{ __html: description }}
            />
          </div>
        )}

        {/* Material */}
        {material && (
          <div>
            <h3 className="font-semibold text-foreground mb-2">Material</h3>
            <p className="text-muted-foreground">{material}</p>
          </div>
        )}

        {/* Care Instructions */}
        {careInstructions && (
          <div>
            <h3 className="font-semibold text-foreground mb-2">Cuidados</h3>
            <p className="text-muted-foreground">{careInstructions}</p>
          </div>
        )}
      </div>
    </div>
  );
}
