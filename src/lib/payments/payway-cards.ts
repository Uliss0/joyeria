export type PaywayEnvironment = "sandbox" | "production";

export interface PaywayPublicCheckoutConfig {
  environment: PaywayEnvironment;
  apiBase: string;
  publicApiKey: string;
  installments: number[];
}

export interface PaywayCardMethod {
  id: number;
  brand: string;
  label: string;
  type: "credit" | "debit";
  cvvLength: 3 | 4;
}

export const PAYWAY_CARD_METHODS: readonly PaywayCardMethod[] = [
  {
    id: 1,
    brand: "Visa",
    label: "Visa Crédito",
    type: "credit",
    cvvLength: 3,
  },
  {
    id: 31,
    brand: "Visa Débito",
    label: "Visa Débito",
    type: "debit",
    cvvLength: 3,
  },
  {
    id: 104,
    brand: "Mastercard",
    label: "Mastercard Crédito",
    type: "credit",
    cvvLength: 3,
  },
  {
    id: 105,
    brand: "Mastercard Débito",
    label: "Mastercard Débito",
    type: "debit",
    cvvLength: 3,
  },
  {
    id: 65,
    brand: "American Express",
    label: "American Express",
    type: "credit",
    cvvLength: 4,
  },
  {
    id: 63,
    brand: "Cabal",
    label: "Cabal Crédito",
    type: "credit",
    cvvLength: 3,
  },
  {
    id: 108,
    brand: "Cabal Débito",
    label: "Cabal Débito",
    type: "debit",
    cvvLength: 3,
  },
  {
    id: 24,
    brand: "Naranja",
    label: "Tarjeta Naranja",
    type: "credit",
    cvvLength: 3,
  },
] as const;

export function getPaywayCardMethod(id: number): PaywayCardMethod | null {
  return PAYWAY_CARD_METHODS.find((method) => method.id === id) ?? null;
}

export function normalizeCardDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export function isValidLuhn(rawDigits: string): boolean {
  const digits = normalizeCardDigits(rawDigits);
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleNext = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (doubleNext) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    doubleNext = !doubleNext;
  }
  return sum % 10 === 0;
}

export function detectPaywayMethodId(
  rawNumber: string,
  cardType: "credit" | "debit",
): number | null {
  const digits = normalizeCardDigits(rawNumber);
  if (digits.length < 4) return null;
  if (/^589562/.test(digits)) return 24; // Naranja (crédito)
  if (/^3[47]/.test(digits)) return 65; // American Express (crédito)
  if (/^(6042|6043|6044|589657)/.test(digits)) {
    return cardType === "debit" ? 108 : 63; // Cabal
  }
  if (/^4/.test(digits)) {
    return cardType === "debit" ? 31 : 1; // Visa
  }
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720)/.test(digits)) {
    return cardType === "debit" ? 105 : 104; // Mastercard
  }
  return null;
}

export interface PaywayTokenizeInput {
  cardNumber: string;
  expirationMonth: string;
  expirationYear: string;
  securityCode: string;
  cardHolderName: string;
  identificationType: "dni" | "cuit" | "cuil";
  identificationNumber: string;
}

export interface PaywayTokenResult {
  token: string;
  bin: string;
  lastFourDigits: string;
}

/**
 * Browser-only direct tokenization against Payway v2 (/tokens) using the Public API Key.
 * Raw card data (PAN/CVV/expiry) is sent straight to Payway and never touches Moksha's backend.
 */
export async function tokenizePaywayCard(
  config: PaywayPublicCheckoutConfig,
  input: PaywayTokenizeInput,
): Promise<PaywayTokenResult> {
  const cardNumber = normalizeCardDigits(input.cardNumber);
  const securityCode = normalizeCardDigits(input.securityCode);
  const identificationNumber = normalizeCardDigits(input.identificationNumber);
  const expirationMonth = input.expirationMonth.trim().padStart(2, "0");
  const rawYear = input.expirationYear.trim();
  const expirationYear = rawYear.length === 4 ? rawYear.slice(-2) : rawYear;
  const cardHolderName = input.cardHolderName.trim().slice(0, 60);

  if (!isValidLuhn(cardNumber)) {
    throw new Error("El número de tarjeta es inválido.");
  }
  if (!/^(0[1-9]|1[0-2])$/.test(expirationMonth) || !/^\d{2}$/.test(expirationYear)) {
    throw new Error("La fecha de vencimiento es inválida (MM/AA).");
  }
  if (!/^\d{3,4}$/.test(securityCode)) {
    throw new Error("El código de seguridad (CVV) es inválido.");
  }
  if (cardHolderName.length < 2) {
    throw new Error("Ingresá el nombre tal como figura en la tarjeta.");
  }
  if (!/^\d{6,12}$/.test(identificationNumber)) {
    throw new Error("Ingresá un número de documento válido sin puntos.");
  }

  const response = await fetch(`${config.apiBase}/tokens`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      apikey: config.publicApiKey,
    },
    body: JSON.stringify({
      card_number: cardNumber,
      card_expiration_month: expirationMonth,
      card_expiration_year: expirationYear,
      security_code: securityCode,
      card_holder_name: cardHolderName,
      card_holder_identification: {
        type: input.identificationType,
        number: identificationNumber,
      },
    }),
  });

  const payload = (await response.json().catch(() => null)) as {
    id?: unknown;
    bin?: unknown;
    last_four_digits?: unknown;
    validation_errors?: Array<{ code?: string; param?: string }>;
    message?: unknown;
  } | null;

  if (!response.ok || typeof payload?.id !== "string" || !payload.id.trim()) {
    const param = payload?.validation_errors?.[0]?.param;
    if (param === "card_number") {
      throw new Error("Verificá el número de tarjeta ingresado.");
    }
    if (param === "card_expiration_month" || param === "card_expiration_year") {
      throw new Error("Verificá la fecha de vencimiento de la tarjeta.");
    }
    if (param === "security_code") {
      throw new Error("Verificá el código de seguridad de la tarjeta.");
    }
    throw new Error(
      "Payway no pudo validar los datos de la tarjeta. Revisá los campos e intentá nuevamente.",
    );
  }

  const bin =
    typeof payload.bin === "string" && /^\d{6,8}$/.test(payload.bin)
      ? payload.bin
      : cardNumber.slice(0, 6);
  const lastFourDigits =
    typeof payload.last_four_digits === "string" &&
    /^\d{4}$/.test(payload.last_four_digits)
      ? payload.last_four_digits
      : cardNumber.slice(-4);

  return {
    token: payload.id.trim(),
    bin,
    lastFourDigits,
  };
}
