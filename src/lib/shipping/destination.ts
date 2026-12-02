// A prepared destination is an operational correction, never a mutation of the
// customer's original checkout address. Keep this module free of server imports.
export interface DestinationAddress {
  firstName: string;
  lastName: string;
  address1: string;
  address2?: string | null;
  city: string;
  state: string;
  zipCode: string;
  phone?: string | null;
}

const PROVINCES: Record<string, string> = {
  A: "Salta",
  B: "Buenos Aires",
  C: "Ciudad Autónoma de Buenos Aires",
  D: "San Luis",
  E: "Entre Ríos",
  F: "La Rioja",
  G: "Santiago del Estero",
  H: "Chaco",
  J: "San Juan",
  K: "Catamarca",
  L: "La Pampa",
  M: "Mendoza",
  N: "Misiones",
  P: "Formosa",
  Q: "Neuquén",
  R: "Río Negro",
  S: "Santa Fe",
  T: "Tucumán",
  U: "Chubut",
  V: "Tierra del Fuego",
  W: "Corrientes",
  X: "Córdoba",
  Y: "Jujuy",
  Z: "Santa Cruz",
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function getOrderDestination<T extends DestinationAddress>(
  original: T,
  preparation: unknown,
  originalEmail: string | null | undefined,
): {
  shippingAddress: T & { recipientName: string };
  recipientEmail: string | null;
} {
  const prepared =
    preparation &&
    typeof preparation === "object" &&
    !Array.isArray(preparation)
      ? (preparation as Record<string, unknown>)
      : {};
  const firstName = text(prepared.recipientFirstName) || original.firstName;
  const lastName = text(prepared.recipientLastName) || original.lastName;
  // A full name may be changed independently; do not guess its first/last parts.
  const recipientName =
    text(prepared.recipientName) || `${firstName} ${lastName}`.trim();
  const street = text(prepared.streetName);
  const number = text(prepared.streetNumber);
  const floor = text(prepared.floor);
  const apartment = text(prepared.apartment);
  const email = text(prepared.recipientEmail);
  const province = text(prepared.provinceCode)?.toUpperCase();
  return {
    shippingAddress: {
      ...original,
      firstName,
      lastName,
      recipientName,
      ...(street && number
        ? {
            address1: `${street} ${number}`,
            address2:
              [floor && `Piso ${floor}`, apartment && `Dpto ${apartment}`]
                .filter(Boolean)
                .join(", ") || null,
          }
        : {}),
      city: text(prepared.city) || original.city,
      state: (province && PROVINCES[province]) || original.state,
      zipCode: text(prepared.postalCode) || original.zipCode,
      phone: text(prepared.recipientPhone) || original.phone,
    },
    recipientEmail:
      email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ? email
        : originalEmail || null,
  };
}
