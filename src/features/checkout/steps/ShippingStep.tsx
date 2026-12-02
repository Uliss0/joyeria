"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/orders";
import type { ShippingMethod, ShippingQuote } from "@/lib/checkout-pricing";
import type { ShippingInfo } from "../types";
import { ShippingQuoteNotice } from "../components/ShippingQuoteNotice";

interface ShippingStepProps {
  initialData?: Partial<ShippingInfo>;
  workflow?: "api" | "micorreo_csv";
  quote: ShippingQuote | null;
  quoteLoading?: boolean;
  quoteError?: string | null;
  onQuoteRetry?: () => void;
  onNext: (data: ShippingInfo) => void;
  onShippingMethodChange?: (method: ShippingMethod) => void;
  onDraftChange?: (data: ShippingInfo) => void;
  onBack?: () => void;
  className?: string;
}

const states = [
  "Ciudad Autónoma de Buenos Aires",
  "Buenos Aires",
  "Córdoba",
  "Santa Fe",
  "Mendoza",
  "Tucumán",
  "Entre Ríos",
  "Salta",
  "Chaco",
  "Corrientes",
  "Misiones",
  "San Juan",
  "Jujuy",
  "Río Negro",
  "Formosa",
  "Neuquén",
  "Chubut",
  "San Luis",
  "Catamarca",
  "La Rioja",
  "La Pampa",
  "Santa Cruz",
  "Santiago del Estero",
  "Tierra del Fuego",
];

export function ShippingStep({
  initialData,
  workflow,
  quote,
  quoteLoading,
  quoteError,
  onQuoteRetry,
  onNext,
  onShippingMethodChange,
  onDraftChange,
  onBack,
  className,
}: ShippingStepProps) {
  const [formData, setFormData] = useState<ShippingInfo>({
    email: initialData?.email || "",
    firstName: initialData?.firstName || "",
    lastName: initialData?.lastName || "",
    address1: initialData?.address1 || "",
    address2: initialData?.address2 || "",
    streetName: initialData?.streetName || "",
    streetNumber: initialData?.streetNumber || "",
    floor: initialData?.floor || "",
    apartment: initialData?.apartment || "",
    city: initialData?.city || "",
    state: initialData?.state || "",
    zipCode: initialData?.zipCode || "",
    phone: initialData?.phone || "",
    saveAddress: initialData?.saveAddress || false,
    shippingMethod: initialData?.shippingMethod || "standard",
    insuranceSelected: initialData?.insuranceSelected || false,
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [structuredAddress, setStructuredAddress] = useState(
    (quote?.workflow ?? workflow)
      ? (quote?.workflow ?? workflow) === "api"
      : Boolean(initialData?.streetName || initialData?.streetNumber),
  );
  useEffect(() => {
    const currentWorkflow = quote?.workflow ?? workflow;
    if (currentWorkflow) setStructuredAddress(currentWorkflow === "api");
  }, [quote?.workflow, workflow]);

  useEffect(() => {
    if (!quote?.insurance.required || formData.insuranceSelected) return;
    const next = { ...formData, insuranceSelected: true };
    setFormData(next);
    onDraftChange?.(next);
  }, [quote?.insurance.required, formData, onDraftChange]);

  const validateForm = (data: ShippingInfo) => {
    const newErrors: Record<string, string> = {};

    if (!data.email) newErrors.email = "Email es requerido";
    if (!data.firstName) newErrors.firstName = "Nombre es requerido";
    if (!data.lastName) newErrors.lastName = "Apellido es requerido";
    if (!data.address1) newErrors.address1 = "Dirección es requerida";
    if (structuredAddress && !data.streetName?.trim())
      newErrors.streetName = "Calle es requerida";
    if (structuredAddress && !data.streetNumber?.trim())
      newErrors.streetNumber = "Altura es requerida";
    if (structuredAddress && (data.streetNumber?.length || 0) > 30)
      newErrors.streetNumber = "Ingresá hasta 30 caracteres.";
    if (structuredAddress && data.address1.length > 191)
      newErrors.streetName =
        "La calle y altura juntas deben tener hasta 191 caracteres.";
    if (structuredAddress && `${data.firstName} ${data.lastName}`.length > 191)
      newErrors.firstName =
        "El nombre completo debe tener hasta 191 caracteres.";
    if (structuredAddress)
      for (const field of ["floor", "apartment"] as const)
        if ((data[field] || "").length > 3)
          newErrors[field] = "Ingresá hasta 3 caracteres.";
    if (!data.city) newErrors.city = "Ciudad es requerida";
    if (!data.state) newErrors.state = "Provincia es requerida";
    if (!data.zipCode) newErrors.zipCode = "Código postal es requerido";
    if (!data.phone) newErrors.phone = "Teléfono es requerido";
    for (const [field, value] of Object.entries(data)) {
      if (typeof value === "string" && value.length > 191)
        newErrors[field] = "Ingresá hasta 191 caracteres.";
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (data.email && !emailRegex.test(data.email)) {
      newErrors.email = "Email inválido";
    }
    if (data.state && !states.includes(data.state))
      newErrors.state = "Seleccioná una provincia válida.";
    if (data.zipCode && !/^(?:\d{4}|[A-Z]\d{4}[A-Z]{3})$/.test(data.zipCode)) {
      newErrors.zipCode =
        "Ingresá 4 números o un CPA completo, por ejemplo C1425ABC.";
    }
    const phoneDigits = data.phone.replace(/\D/g, "");
    if (
      data.phone &&
      (!/^\+?[\d\s().-]+$/.test(data.phone) ||
        phoneDigits.length < 8 ||
        phoneDigits.length > 15)
    ) {
      newErrors.phone = "Ingresá un teléfono válido, con código de área.";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized: ShippingInfo = {
      ...formData,
      email: formData.email.trim(),
      firstName: formData.firstName.trim(),
      lastName: formData.lastName.trim(),
      address1: structuredAddress
        ? [formData.streetName?.trim(), formData.streetNumber?.trim()]
            .filter(Boolean)
            .join(" ")
        : formData.address1.trim(),
      address2: structuredAddress
        ? [
            formData.floor?.trim() && `Piso ${formData.floor.trim()}`,
            formData.apartment?.trim() && `Dpto ${formData.apartment.trim()}`,
          ]
            .filter(Boolean)
            .join(", ")
        : formData.address2.trim(),
      streetName: formData.streetName?.trim(),
      streetNumber: formData.streetNumber?.trim(),
      floor: formData.floor?.trim(),
      apartment: formData.apartment?.trim(),
      city: formData.city.trim(),
      state: formData.state.trim(),
      zipCode: formData.zipCode.replace(/\s+/g, "").toUpperCase(),
      phone: formData.phone.trim(),
      insuranceSelected:
        quote?.insurance.selected ?? Boolean(formData.insuranceSelected),
    };
    setFormData(normalized);
    if (
      validateForm(normalized) &&
      quote &&
      Date.parse(quote.expiresAt) > Date.now() &&
      quote.options.some(
        (option) => option.method === normalized.shippingMethod,
      )
    ) {
      onNext(normalized);
    }
  };

  const handleInputChange = (
    field: keyof ShippingInfo,
    value: string | boolean,
  ) => {
    const next = { ...formData, [field]: value };
    if (structuredAddress && ["streetName", "streetNumber"].includes(field))
      next.address1 = [next.streetName, next.streetNumber]
        .filter(Boolean)
        .join(" ");
    if (structuredAddress && ["floor", "apartment"].includes(field))
      next.address2 = [
        next.floor && `Piso ${next.floor}`,
        next.apartment && `Dpto ${next.apartment}`,
      ]
        .filter(Boolean)
        .join(", ");
    setFormData(next);
    onDraftChange?.(next);
    if (
      field === "shippingMethod" &&
      (value === "standard" || value === "express")
    ) {
      onShippingMethodChange?.(value);
    }
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: "" }));
    }
  };

  return (
    <div
      className={cn(
        "max-w-2xl mx-auto bg-card border border-border rounded-3xl p-6 md:p-8 shadow-sm text-foreground",
        className,
      )}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* Contact Information */}
        <div className="space-y-4">
          <h3 className="text-lg font-serif font-semibold text-foreground border-b border-border/50 pb-2">
            Información de contacto
          </h3>

          <div>
            <Label
              htmlFor="email"
              className="text-foreground font-medium text-sm"
            >
              Email *
            </Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              maxLength={191}
              aria-invalid={Boolean(errors.email)}
              value={formData.email}
              onChange={(e) => handleInputChange("email", e.target.value)}
              className={cn("mt-1.5", errors.email && "border-red-500")}
              placeholder="tu@email.com"
            />
            {errors.email && (
              <p className="text-sm text-red-600 mt-1">{errors.email}</p>
            )}
          </div>
        </div>

        {/* Shipping Address */}
        <div className="space-y-4">
          <h3 className="text-lg font-serif font-semibold text-foreground border-b border-border/50 pb-2">
            Dirección de envío
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label
                htmlFor="firstName"
                className="text-foreground font-medium text-sm"
              >
                Nombre *
              </Label>
              <Input
                id="firstName"
                autoComplete="given-name"
                maxLength={191}
                aria-invalid={Boolean(errors.firstName)}
                value={formData.firstName}
                onChange={(e) => handleInputChange("firstName", e.target.value)}
                className={cn("mt-1.5", errors.firstName && "border-red-500")}
              />
              {errors.firstName && (
                <p className="text-sm text-red-600 mt-1">{errors.firstName}</p>
              )}
            </div>

            <div>
              <Label
                htmlFor="lastName"
                className="text-foreground font-medium text-sm"
              >
                Apellido *
              </Label>
              <Input
                id="lastName"
                autoComplete="family-name"
                maxLength={191}
                aria-invalid={Boolean(errors.lastName)}
                value={formData.lastName}
                onChange={(e) => handleInputChange("lastName", e.target.value)}
                className={cn("mt-1.5", errors.lastName && "border-red-500")}
              />
              {errors.lastName && (
                <p className="text-sm text-red-600 mt-1">{errors.lastName}</p>
              )}
            </div>
          </div>

          {structuredAddress ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  ["streetName", "Calle *", "Nombre de la calle"],
                  ["streetNumber", "Altura *", "Número o S/N"],
                  ["floor", "Piso (opcional)", ""],
                  ["apartment", "Departamento (opcional)", ""],
                ] as const
              ).map(([field, label, placeholder]) => (
                <div key={field}>
                  <Label
                    htmlFor={field}
                    className="text-foreground font-medium text-sm"
                  >
                    {label}
                  </Label>
                  <Input
                    id={field}
                    value={formData[field] || ""}
                    maxLength={
                      field === "floor" || field === "apartment"
                        ? 3
                        : field === "streetNumber"
                          ? 30
                          : 191
                    }
                    aria-invalid={Boolean(errors[field])}
                    onChange={(event) =>
                      handleInputChange(field, event.target.value)
                    }
                    className={cn("mt-1.5", errors[field] && "border-red-500")}
                    placeholder={placeholder}
                  />
                  {errors[field] && (
                    <p className="text-sm text-red-600 mt-1">{errors[field]}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <>
              <div>
                <Label
                  htmlFor="address1"
                  className="text-foreground font-medium text-sm"
                >
                  Dirección *
                </Label>
                <Input
                  id="address1"
                  autoComplete="address-line1"
                  maxLength={191}
                  aria-invalid={Boolean(errors.address1)}
                  value={formData.address1}
                  onChange={(e) =>
                    handleInputChange("address1", e.target.value)
                  }
                  className={cn("mt-1.5", errors.address1 && "border-red-500")}
                  placeholder="Calle y número"
                />
                {errors.address1 && (
                  <p className="text-sm text-red-600 mt-1">{errors.address1}</p>
                )}
              </div>

              <div>
                <Label
                  htmlFor="address2"
                  className="text-foreground font-medium text-sm"
                >
                  Apartamento, piso, etc. (opcional)
                </Label>
                <Input
                  id="address2"
                  autoComplete="address-line2"
                  maxLength={191}
                  value={formData.address2}
                  onChange={(e) =>
                    handleInputChange("address2", e.target.value)
                  }
                  className="mt-1.5"
                />
              </div>
            </>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <Label
                htmlFor="city"
                className="text-foreground font-medium text-sm"
              >
                Ciudad *
              </Label>
              <Input
                id="city"
                autoComplete="address-level2"
                maxLength={191}
                aria-invalid={Boolean(errors.city)}
                value={formData.city}
                onChange={(e) => handleInputChange("city", e.target.value)}
                className={cn("mt-1.5", errors.city && "border-red-500")}
              />
              {errors.city && (
                <p className="text-sm text-red-600 mt-1">{errors.city}</p>
              )}
            </div>

            <div>
              <Label
                htmlFor="state"
                className="text-foreground font-medium text-sm"
              >
                Provincia *
              </Label>
              <Select
                value={formData.state}
                onValueChange={(value) => handleInputChange("state", value)}
              >
                <SelectTrigger
                  id="state"
                  aria-invalid={Boolean(errors.state)}
                  className={cn("mt-1.5", errors.state && "border-red-500")}
                >
                  <SelectValue placeholder="Seleccionar provincia" />
                </SelectTrigger>
                <SelectContent>
                  {states.map((state) => (
                    <SelectItem key={state} value={state}>
                      {state}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.state && (
                <p className="text-sm text-red-600 mt-1">{errors.state}</p>
              )}
            </div>

            <div>
              <Label
                htmlFor="zipCode"
                className="text-foreground font-medium text-sm"
              >
                Código postal *
              </Label>
              <Input
                id="zipCode"
                autoComplete="postal-code"
                maxLength={12}
                aria-invalid={Boolean(errors.zipCode)}
                placeholder="8000 o B8000ABC"
                value={formData.zipCode}
                onChange={(e) => handleInputChange("zipCode", e.target.value)}
                className={cn("mt-1.5", errors.zipCode && "border-red-500")}
              />
              {errors.zipCode && (
                <p className="text-sm text-red-600 mt-1">{errors.zipCode}</p>
              )}
            </div>
          </div>

          <div>
            <Label
              htmlFor="phone"
              className="text-foreground font-medium text-sm"
            >
              Teléfono *
            </Label>
            <Input
              id="phone"
              type="tel"
              autoComplete="tel"
              maxLength={32}
              aria-invalid={Boolean(errors.phone)}
              value={formData.phone}
              onChange={(e) => handleInputChange("phone", e.target.value)}
              className={cn("mt-1.5", errors.phone && "border-red-500")}
              placeholder="+54 2915666668"
            />
            {errors.phone && (
              <p className="text-sm text-red-600 mt-1">{errors.phone}</p>
            )}
          </div>
        </div>

        {/* Shipping Options */}
        <div className="space-y-4">
          <h3 className="text-lg font-serif font-semibold text-foreground border-b border-border/50 pb-2">
            Método de envío
          </h3>

          <ShippingQuoteNotice
            loading={quoteLoading}
            error={quoteError}
            onRetry={onQuoteRetry}
          />
          {!quote && !quoteLoading && !quoteError && (
            <p className="text-sm text-muted-foreground">
              Ingresá tu código postal para consultar los envíos disponibles.
            </p>
          )}
          <div className="space-y-3">
            {quote?.options.map((option) => (
              <label
                key={option.method}
                className={cn(
                  "flex items-center space-x-3 p-4 rounded-xl border transition-all cursor-pointer",
                  formData.shippingMethod === option.method
                    ? "bg-gold-500/10 border-gold-500 shadow-sm"
                    : "bg-background/60 border-border hover:border-border/80",
                )}
              >
                <input
                  type="radio"
                  name="shipping"
                  value={option.method}
                  checked={formData.shippingMethod === option.method}
                  onChange={() =>
                    handleInputChange("shippingMethod", option.method)
                  }
                  className="text-gold-600 focus:ring-gold-500"
                />
                <div className="flex-1">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium text-foreground">
                      {option.label}
                    </span>
                    <span className="font-medium text-foreground">
                      {option.freeShipping
                        ? "Gratis"
                        : formatCurrency(option.cost)}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {option.source === "correo"
                      ? "Correo Argentino"
                      : "Tarifa de la tienda"}
                    {option.estimatedDelivery &&
                      ` · Estimado: ${option.estimatedDelivery}`}
                  </p>
                  {option.freeShipping && (
                    <p className="text-xs text-muted-foreground">
                      Promoción de envío gratuito aplicada.
                    </p>
                  )}
                </div>
              </label>
            ))}
          </div>
          {quote?.freeShippingThreshold &&
            !quote.options.some((option) => option.freeShipping) && (
              <p className="text-sm text-muted-foreground">
                Envío estándar gratis desde{" "}
                {formatCurrency(quote.freeShippingThreshold)} en productos.
              </p>
            )}
          <p className="text-xs text-muted-foreground">
            Envíos a domicilio en Argentina. Los plazos son estimados desde el
            despacho y dependen del destino.
          </p>
        </div>

        {quote && (
          <div className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
            <div className="flex items-start gap-3">
              <Checkbox
                id="insuranceSelected"
                checked={quote.insurance.selected}
                disabled={
                  !quote.insurance.available || quote.insurance.required
                }
                onCheckedChange={(checked) =>
                  handleInputChange("insuranceSelected", checked === true)
                }
                aria-describedby="insuranceDetails"
                className="mt-0.5"
              />
              <div className="flex-1">
                <Label
                  htmlFor="insuranceSelected"
                  className="flex items-center justify-between gap-3 text-sm font-medium text-foreground"
                >
                  <span>
                    {quote.insurance.label}
                    {quote.insurance.required ? " · requerido" : ""}
                  </span>
                  {quote.insurance.available && (
                    <span>{formatCurrency(quote.insurance.quotedCost)}</span>
                  )}
                </Label>
                <div
                  id="insuranceDetails"
                  className="mt-1 space-y-1 text-xs text-muted-foreground"
                >
                  {quote.insurance.available ? (
                    <>
                      <p>
                        Valor a declarar:{" "}
                        {formatCurrency(quote.insurance.declaredValue)}. La
                        cobertura se contrata al despachar el pedido.
                      </p>
                      <p>
                        El envío gratuito no incluye el cargo de Valor
                        Declarado.
                      </p>
                      {quote.insurance.terms && (
                        <p className="whitespace-pre-line">
                          {quote.insurance.terms}
                        </p>
                      )}
                    </>
                  ) : (
                    <p>
                      {quote.insurance.unavailableReason ||
                        "Esta opción todavía no está disponible para el pedido."}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {!quote &&
          !quoteLoading &&
          quoteError &&
          formData.insuranceSelected && (
            <div className="space-y-3 rounded-xl border border-border bg-background/60 p-4 text-sm">
              <p className="text-muted-foreground">
                No pudimos cotizar Valor Declarado para esta compra. Podés
                quitar la solicitud y consultar nuevamente; si el servicio
                requiere cobertura, te indicaremos cómo coordinarlo.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleInputChange("insuranceSelected", false)}
              >
                Quitar solicitud de Valor Declarado
              </Button>
            </div>
          )}

        {/* Save Address */}
        <div className="flex items-center space-x-2 pt-2">
          <Checkbox
            id="saveAddress"
            checked={formData.saveAddress}
            onCheckedChange={(checked) =>
              handleInputChange("saveAddress", !!checked)
            }
          />
          <Label
            htmlFor="saveAddress"
            className="text-sm text-foreground cursor-pointer"
          >
            Guardar esta dirección para futuras compras
          </Label>
        </div>

        {/* Navigation */}
        <div className="flex justify-between pt-6 border-t border-border">
          {onBack && (
            <Button
              type="button"
              variant="outline"
              onClick={onBack}
              className="border-border text-foreground hover:bg-muted cursor-pointer"
            >
              Volver al carrito
            </Button>
          )}
          <Button
            type="submit"
            disabled={
              !quote ||
              !quote.options.some(
                (option) => option.method === formData.shippingMethod,
              )
            }
            className="btn-gold text-white ml-auto cursor-pointer"
          >
            Continuar al pago
          </Button>
        </div>
      </form>
    </div>
  );
}
