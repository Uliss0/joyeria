"use client";

import Image from "next/image";
import Link from "next/link";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Minus, Plus, X, ShoppingBag } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { IconButton } from "./IconButton";
import {
  useCartItems,
  useCartSubtotal,
  useCartUpdateQuantity,
  useCartRemoveItem,
  useCartClearCart,
  useCartCloseCart,
  useCartIsOpen,
} from "@/shared/store/cartStore";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/orders";

interface CartItemProps {
  item: {
    id: string;
    productId: string;
    name: string;
    slug: string;
    price: number;
    quantity: number;
    image: string;
    variants: Record<string, string>;
    maxStock: number;
  };
  onUpdateQuantity: (itemId: string, quantity: number) => void;
  onRemove: (itemId: string) => void;
  onNavigate: () => void;
}

const CartItem = ({
  item,
  onUpdateQuantity,
  onRemove,
  onNavigate,
}: CartItemProps) => {
  const handleQuantityChange = (newQuantity: number) => {
    if (
      !Number.isSafeInteger(newQuantity) ||
      newQuantity < 1 ||
      newQuantity > item.maxStock
    )
      return;
    onUpdateQuantity(item.id, newQuantity);
  };

  const selectedVariants = Object.entries(item.variants || {})
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ");

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex space-x-4 py-4 border-b border-[var(--cart-border,rgba(255,255,255,0.08))] last:border-b-0"
    >
      {/* Product Image */}
      <Link
        href={`/producto/${item.slug}`}
        onClick={onNavigate}
        className="flex-shrink-0"
      >
        <div className="relative w-16 h-16 bg-muted/40 rounded-lg overflow-hidden">
          <Image
            src={item.image}
            alt={item.name}
            fill
            className="object-cover"
            sizes="64px"
          />
        </div>
      </Link>

      {/* Product Details */}
      <div className="flex-1 min-w-0">
        <Link href={`/producto/${item.slug}`} onClick={onNavigate}>
          <h4 className="font-medium text-foreground hover:text-gold-600 transition-colors line-clamp-2">
            {item.name}
          </h4>
        </Link>

        {selectedVariants && (
          <p className="text-sm text-muted-foreground mt-1">
            {selectedVariants}
          </p>
        )}

        <div className="flex items-center justify-between mt-2">
          <span className="font-semibold text-foreground">
            {formatCurrency(item.price)}
          </span>

          {/* Quantity Controls */}
          <div className="flex items-center space-x-2">
            <div className="flex items-center border border-border rounded-md">
              <button
                type="button"
                onClick={() => handleQuantityChange(item.quantity - 1)}
                disabled={item.quantity <= 1}
                className="p-1 hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label={`Disminuir cantidad de ${item.name}`}
              >
                <Minus className="w-3 h-3" />
              </button>
              <span
                className="px-3 py-1 text-sm font-medium min-w-[2rem] text-center"
                aria-live="polite"
              >
                {item.quantity}
              </span>
              <button
                type="button"
                onClick={() => handleQuantityChange(item.quantity + 1)}
                disabled={item.quantity >= item.maxStock}
                className="p-1 hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label={`Aumentar cantidad de ${item.name}`}
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            <IconButton
              icon={X}
              size="sm"
              onClick={() => onRemove(item.id)}
              className="text-muted-foreground hover:text-red-500"
              aria-label={`Quitar ${item.name} del carrito`}
            />
          </div>
        </div>

        {/* Subtotal */}
        <div className="text-sm text-muted-foreground mt-1">
          Subtotal: {formatCurrency(item.price * item.quantity)}
        </div>
      </div>
    </motion.div>
  );
};

interface CartProps {
  className?: string;
}

export function Cart({ className }: CartProps) {
  const items = useCartItems();
  const subtotal = useCartSubtotal();
  const isOpen = useCartIsOpen();
  const updateQuantity = useCartUpdateQuantity();
  const removeItem = useCartRemoveItem();
  const clearCart = useCartClearCart();
  const closeCart = useCartCloseCart();
  const itemsCount = items.reduce((sum, item) => sum + item.quantity, 0);

  if (!isOpen) return null;

  return (
    <DialogPrimitive.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) closeCart();
      }}
    >
      <DialogPrimitive.Portal>
        {/* Backdrop */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-black/60 animate-fade-in" />

        {/* Panel */}
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            "cart-panel fixed right-0 top-0 z-[101] h-dvh w-full sm:w-[28rem] animate-slide-in-right flex flex-col shadow-2xl",
            className,
          )}
        >
          {/* Header */}
          <div className="flex items-center gap-3 p-6 border-b border-[var(--cart-border,rgba(255,255,255,0.08))]">
            <ShoppingBag className="w-5 h-5 text-primary flex-shrink-0" />
            <DialogPrimitive.Title className="font-serif text-xl font-semibold tracking-wide flex-1">
              Carrito de Compras
            </DialogPrimitive.Title>
            <span className="text-xs font-sans font-medium opacity-60">
              {itemsCount} {itemsCount === 1 ? "unidad" : "unidades"}
            </span>
            <button
              type="button"
              onClick={closeCart}
              className="p-1.5 opacity-60 hover:opacity-100 transition-opacity"
              aria-label="Cerrar carrito"
            >
              <X size={18} />
            </button>
          </div>

          {items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-6">
              <ShoppingBag className="w-16 h-16 mb-4 opacity-20" />
              <h3 className="text-lg font-medium mb-2">
                Tu carrito está vacío
              </h3>
              <p className="opacity-60 mb-6">
                Descubre nuestras joyas premium y agrega tus favoritas.
              </p>
              <Button
                onClick={closeCart}
                className="bg-gold-600 hover:bg-gold-700 text-white font-medium"
                asChild
              >
                <Link href="/coleccion">Explorar Colección</Link>
              </Button>
            </div>
          ) : (
            <>
              {/* Cart Items */}
              <div className="flex-1 overflow-y-auto px-6 py-4">
                <AnimatePresence>
                  {items.map((item) => (
                    <CartItem
                      key={item.id}
                      item={item}
                      onUpdateQuantity={updateQuantity}
                      onRemove={removeItem}
                      onNavigate={closeCart}
                    />
                  ))}
                </AnimatePresence>
              </div>

              {/* Cart Summary */}
              <div className="px-6 pb-6 pt-4 space-y-4 border-t border-[var(--cart-border,rgba(255,255,255,0.08))]">
                {/* Totals */}
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="opacity-60">Subtotal</span>
                    <span>{formatCurrency(subtotal)}</span>
                  </div>
                  <p className="text-xs opacity-60">
                    Elegís el método y el costo de envío al continuar con la
                    compra.
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="space-y-3">
                  <Button
                    asChild
                    className="w-full bg-gold-600 hover:bg-gold-700 text-white py-3"
                    size="lg"
                  >
                    <Link href="/checkout" onClick={closeCart}>
                      Continuar con la compra
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    onClick={closeCart}
                    className="w-full font-medium"
                    style={{ borderColor: "#c19659", color: "#c19659" }}
                    asChild
                  >
                    <Link href="/coleccion">Continuar Comprando</Link>
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={clearCart}
                    className="w-full text-red-500 hover:text-red-600 hover:bg-red-500/10"
                  >
                    Vaciar Carrito
                  </Button>
                </div>

                {/* Trust Indicators */}
                <div className="text-center text-xs opacity-50 space-y-1">
                  <p>
                    Las opciones de pago y entrega se confirman en el checkout.
                  </p>
                </div>
              </div>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
