"use client";

import Image from "next/image";
import { useCartItems, useCartSubtotal } from "@/shared/store/cartStore";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/orders";
import type { ShippingMethod, ShippingQuote } from "@/lib/checkout-pricing";

interface OrderSummaryProps {
  className?: string;
  showEditButton?: boolean;
  onEditCart?: () => void;
  shippingMethod?: ShippingMethod;
  quote: ShippingQuote | null;
}

export function OrderSummary({
  className,
  showEditButton = true,
  onEditCart,
  shippingMethod = "standard",
  quote,
}: OrderSummaryProps) {
  const items = useCartItems();
  const cartSubtotal = useCartSubtotal();
  const subtotal = quote?.subtotal ?? cartSubtotal;
  const option = quote?.options.find(
    (entry) => entry.method === shippingMethod,
  );
  const total = option
    ? (Math.round(subtotal * 100) +
        Math.round(option.cost * 100) +
        Math.round((quote?.insurance.cost ?? 0) * 100)) /
      100
    : null;

  return (
    <div
      className={cn(
        "bg-card border border-border rounded-2xl p-6 shadow-sm text-foreground",
        className,
      )}
    >
      <div className="flex items-center justify-between mb-4 border-b border-border/50 pb-3">
        <h3 className="text-lg font-serif font-semibold text-foreground">
          Resumen de la orden
        </h3>
        {showEditButton && onEditCart && (
          <button
            type="button"
            onClick={onEditCart}
            className="text-sm text-gold-600 hover:text-gold-700 dark:text-gold-400 underline cursor-pointer"
          >
            Editar carrito
          </button>
        )}
      </div>

      {/* Cart Items */}
      <div className="space-y-4 mb-6">
        {items.map((item) => (
          <div key={item.id} className="flex space-x-3">
            <div className="relative w-16 h-16 bg-muted rounded-xl overflow-hidden flex-shrink-0 border border-border/50">
              <Image
                src={item.image}
                alt={item.name}
                fill
                className="object-cover"
                sizes="64px"
              />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-medium text-foreground truncate">
                {item.name}
              </h4>
              <div className="text-sm text-muted-foreground font-sans">
                {Object.entries(item.variants || {})
                  .filter(([, value]) => Boolean(value))
                  .map(([key, value]) => `${key}: ${value}`)
                  .join(" • ")}
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-sm text-muted-foreground">
                  Cant: {item.quantity}
                </span>
                <span className="font-medium text-foreground">
                  {formatCurrency(item.price * item.quantity)}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Totals */}
      <div className="border-t border-border pt-4 space-y-2.5">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-medium text-foreground">
            {formatCurrency(subtotal)}
          </span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">
            {option?.label ?? "Envío"}
          </span>
          <span className="font-medium text-foreground">
            {option
              ? option.freeShipping
                ? "Gratis"
                : formatCurrency(option.cost)
              : "A calcular"}
          </span>
        </div>
        {quote?.insurance.selected && (
          <div className="flex justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {quote.insurance.label}
            </span>
            <span className="font-medium text-foreground">
              {formatCurrency(quote.insurance.cost)}
            </span>
          </div>
        )}
        <div className="flex justify-between font-serif font-semibold text-xl border-t border-border pt-3 text-foreground">
          <span>Total</span>
          <span>{total !== null ? formatCurrency(total) : "A calcular"}</span>
        </div>
      </div>

      {/* Trust Indicators */}
      <div className="mt-6 pt-4 border-t border-border/60">
        <div className="flex items-center justify-center space-x-6 text-xs text-muted-foreground">
          <div className="flex items-center space-x-1.5">
            <svg
              className="w-4 h-4 text-gold-600 dark:text-gold-400"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path
                fillRule="evenodd"
                d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z"
                clipRule="evenodd"
              />
            </svg>
            <span>Pagos seguros</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <svg
              className="w-4 h-4 text-gold-600 dark:text-gold-400"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                clipRule="evenodd"
              />
            </svg>
            <span>Entrega coordinada</span>
          </div>
        </div>
      </div>
    </div>
  );
}
