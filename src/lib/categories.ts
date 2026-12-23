export interface DefaultCategory {
  name: string;
  slug: string;
  description: string;
}

export const DIJES_CATEGORY: DefaultCategory = {
  name: "Dijes",
  slug: "dijes",
  description: "Dijes y colgantes de diseño",
};

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { name: "Anillos", slug: "anillos", description: "Anillos de distintos estilos" },
  { name: "Collares", slug: "collares", description: "Collares elegantes y modernos" },
  DIJES_CATEGORY,
  { name: "Pulseras", slug: "pulseras", description: "Pulseras y brazaletes" },
  { name: "Aros", slug: "aros", description: "Aros y pendientes" },
  { name: "Relojes", slug: "relojes", description: "Relojería de precisión y distinción" },
  { name: "Piezas Únicas", slug: "piezas-unicas", description: "Creaciones irrepetibles de alta joyería" },
];

export const ATELIER_CATEGORY_SLUGS = ["collares", "dijes", "aros"] as const;
export type AtelierCategorySlug = (typeof ATELIER_CATEGORY_SLUGS)[number];
