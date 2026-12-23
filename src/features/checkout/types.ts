import type { PaymentMethodValue } from "@/lib/orders";

export interface ShippingInfo {
  email: string;
  firstName: string;
  lastName: string;
  address1: string;
  address2: string;
  streetName?: string;
  streetNumber?: string;
  floor?: string;
  apartment?: string;
  city: string;
  state: string;
  zipCode: string;
  phone: string;
  saveAddress: boolean;
  shippingMethod: "standard" | "express";
  insuranceSelected?: boolean;
}

export interface PaymentInfo {
  paymentMethod: PaymentMethodValue;
}

export interface CheckoutItem {
  id: string;
  productId: string;
  name: string;
  slug: string;
  price: number;
  quantity: number;
  image: string;
  variants: Record<string, string>;
  maxStock: number;
}

export interface CheckoutOrderResponse {
  id: string;
  orderNumber: string;
  status: string;
  total: number;
  paymentMethod: string | null;
  modoPayment?: {
    status: string;
    installments: number | null;
    paidAmount?: number | null;
  };
  paywayPayment?: {
    status: string;
    cardBrand?: string | null;
    lastFourDigits?: string | null;
    installments: number | null;
    paidAmount?: number | null;
    ticket?: string | null;
    statusMessage?: string | null;
  };
  contactEmail?: string | null;
  shippingMethod?: "standard" | "express" | null;
  trackingNumber: string | null;
  createdAt: string;
  shippingAddress: {
    firstName: string;
    lastName: string;
    city: string;
    state: string;
    zipCode: string;
  };
  items: Array<{
    id: string;
    productId: string;
    name: string;
    slug: string;
    image: string | null;
    quantity: number;
    price: number;
  }>;
}
