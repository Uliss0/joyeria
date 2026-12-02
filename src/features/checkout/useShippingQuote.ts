"use client";

import { useCallback, useEffect, useState } from "react";
import type { ShippingQuote } from "@/lib/checkout-pricing";
import type { CheckoutItem, ShippingInfo } from "./types";

function isShippingQuote(value: unknown): value is ShippingQuote {
  if (!value || typeof value !== "object") return false;
  const quote = value as ShippingQuote;
  return (
    Number.isFinite(quote.subtotal) &&
    quote.subtotal >= 0 &&
    quote.insurance &&
    typeof quote.insurance.available === "boolean" &&
    typeof quote.insurance.required === "boolean" &&
    typeof quote.insurance.selected === "boolean" &&
    Number.isFinite(quote.insurance.cost) &&
    quote.insurance.cost >= 0 &&
    Number.isFinite(quote.insurance.quotedCost) &&
    quote.insurance.quotedCost >= quote.insurance.cost &&
    Number.isFinite(quote.insurance.declaredValue) &&
    quote.insurance.declaredValue >= 0 &&
    (quote.insurance.maxDeclaredValue === null ||
      (Number.isFinite(quote.insurance.maxDeclaredValue) &&
        quote.insurance.maxDeclaredValue > 0)) &&
    typeof quote.insurance.label === "string" &&
    typeof quote.insurance.terms === "string" &&
    (quote.insurance.unavailableReason === null ||
      typeof quote.insurance.unavailableReason === "string") &&
    (!quote.insurance.selected || quote.insurance.available) &&
    (!quote.insurance.required || quote.insurance.selected) &&
    (quote.insurance.selected || quote.insurance.cost === 0) &&
    (quote.freeShippingThreshold === null ||
      (Number.isFinite(quote.freeShippingThreshold) &&
        quote.freeShippingThreshold > 0)) &&
    typeof quote.expiresAt === "string" &&
    Date.parse(quote.expiresAt) > Date.now() &&
    Array.isArray(quote.options) &&
    quote.options.length > 0 &&
    quote.options.length <= 2 &&
    new Set(quote.options.map((option) => option?.method)).size ===
      quote.options.length &&
    quote.options.every(
      (option) =>
        option &&
        ["standard", "express"].includes(option.method) &&
        typeof option.label === "string" &&
        typeof option.estimatedDelivery === "string" &&
        Number.isFinite(option.cost) &&
        option.cost >= 0 &&
        Number.isFinite(option.originalCost) &&
        option.originalCost >= option.cost &&
        ["fixed", "correo"].includes(option.source) &&
        typeof option.freeShipping === "boolean",
    )
  );
}

export function useShippingQuote(
  shipping: Partial<ShippingInfo> | null,
  items: CheckoutItem[],
  enabled: boolean,
) {
  const zipCode = (shipping?.zipCode || "").replace(/\s+/g, "").toUpperCase();
  const validZip = /^(?:\d{4}|[A-Z]\d{4}[A-Z]{3})$/.test(zipCode);
  // Include the destination and cart in the key so an old response cannot price
  // a newly edited address or quantity, even before an effect has run.
  const requestKey =
    enabled && validZip && items.length
      ? JSON.stringify({
          zipCode,
          insuranceSelected: Boolean(shipping?.insuranceSelected),
          destination: [
            shipping?.address1,
            shipping?.address2,
            shipping?.streetName,
            shipping?.streetNumber,
            shipping?.floor,
            shipping?.apartment,
            shipping?.city,
            shipping?.state,
          ].map((value) => (value || "").trim()),
          items: items.map(({ productId, quantity, price, variants }) => ({
            productId,
            quantity,
            price,
            variants,
          })),
        })
      : "";
  const [attempt, setAttempt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const [result, setResult] = useState<{
    key: string;
    quote: ShippingQuote | null;
    loading: boolean;
    error: string | null;
  }>({ key: "", quote: null, loading: false, error: null });
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!requestKey) {
      setResult({ key: "", quote: null, loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    let active = true;
    setResult({ key: requestKey, quote: null, loading: true, error: null });
    const timer = setTimeout(async () => {
      try {
        const request = JSON.parse(requestKey) as {
          zipCode: string;
          insuranceSelected: boolean;
          items: Array<{ productId: string; quantity: number }>;
        };
        const response = await fetch("/api/shipping/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({
            zipCode: request.zipCode,
            insuranceSelected: request.insuranceSelected,
            items: request.items.map(({ productId, quantity }) => ({
              productId,
              quantity,
            })),
          }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? "Tu sesión venció. Iniciá sesión para calcular el envío."
              : payload?.message ||
                  "No pudimos calcular el envío. Volvé a intentar.",
          );
        }
        if (!isShippingQuote(payload?.quote))
          throw new Error(
            "No pudimos obtener una cotización vigente. Volvé a intentar.",
          );
        if (active) {
          setClock(Date.now());
          setResult({
            key: requestKey,
            quote: payload.quote,
            loading: false,
            error: null,
          });
        }
      } catch (error) {
        if (active)
          setResult({
            key: requestKey,
            quote: null,
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "No pudimos calcular el envío.",
          });
      }
    }, 350);
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [requestKey, attempt]);

  useEffect(() => {
    if (!result.quote || result.key !== requestKey) return;
    const timer = setTimeout(
      () => setClock(Date.now()),
      Math.max(0, Date.parse(result.quote.expiresAt) - Date.now() + 1),
    );
    return () => clearTimeout(timer);
  }, [result, requestKey]);

  const matches = Boolean(requestKey) && result.key === requestKey;
  const expired =
    matches &&
    result.quote !== null &&
    Date.parse(result.quote.expiresAt) <= Math.max(clock, Date.now());
  return {
    quote: matches && !expired ? result.quote : null,
    loading: Boolean(requestKey) && (!matches || result.loading),
    error: matches
      ? expired
        ? "La cotización venció. Volvé a calcular el envío."
        : result.error
      : null,
    retry,
  };
}
