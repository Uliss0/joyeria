"use client";

import { Suspense, useState, useEffect, useMemo, useDeferredValue } from "react";
import { useSearchParams } from "next/navigation";
import { ProductFilters } from "./components/ProductFilters";
import { ProductGrid } from "./components/ProductGrid";
import { CollectionHeader } from "./components/CollectionHeader";

// Definición de la interfaz Product (copiada de ProductGrid para asegurar compatibilidad)
interface Product {
  id: string;
  name: string;
  slug: string;
  description?: string; // Added description property
  material?: string;
  gender?: string;
  price: number;
  compareAtPrice?: number;
  images: Array<{
    url: string;
    alt: string;
    isMain: boolean;
  }>;
  category: {
    name: string;
    slug: string;
  };
  isFeatured?: boolean;
  isNew?: boolean;
  tags?: Array<{
    name: string;
    slug?: string;
    color?: string;
  }>;
}

interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

const normalizeValue = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const slugifyValue = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
const genderValues = new Set(["mujer", "hombre", "unisex"]);
const searchStopWords = new Set(["de", "del", "la", "el", "los", "las", "y", "en", "para", "con", "un", "una", "unos", "unas"]);
const tagToValue = (tag?: { name?: string; slug?: string }) => {
  const raw = tag?.slug || tag?.name || "";
  return slugifyValue(raw);
};

function getProductSearchText(product: Product) {
  return [
    product.name,
    product.description || "",
    product.material || "",
    product.gender || "",
    product.category?.name || "",
    product.category?.slug || "",
    product.slug,
    product.tags?.map((tag) => tag.name).join(" ") || "",
    product.tags?.map((tag) => tag.slug || "").join(" ") || "",
  ]
    .join(" ")
    .toLowerCase();
}

function tokenMatchesSearch(token: string, searchableText: string) {
  if (!token) return true;
  return searchableText.includes(token);
}

function matchesSearchTerm(product: Product, term: string) {
  const normalizedTerm = normalizeValue(term);
  if (!normalizedTerm) return true;

  const searchableText = normalizeValue(getProductSearchText(product));
  if (searchableText.includes(normalizedTerm)) return true;

  const tokens = normalizedTerm
    .split(/[^a-z0-9]+/g)
    .map((token) => token.trim())
    .filter((token) => token.length > 1 && !searchStopWords.has(token));

  if (tokens.length === 0) return searchableText.includes(normalizedTerm);

  return tokens.every((token) => tokenMatchesSearch(token, searchableText));
}

function CollectionContent() {
  const searchParams = useSearchParams();
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 12;

  // Fetch products from API on mount
  useEffect(() => {
    let mounted = true;

    const fetchProducts = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/products?limit=200');
        if (!res.ok) throw new Error('Failed to fetch products');
        const data = await res.json();
        if (mounted) setAllProducts(data?.products || []);
      } catch (e) {
        console.error('Error fetching products:', e);
        if (mounted) setAllProducts([]);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    fetchProducts();

    return () => {
      mounted = false;
    };
  }, []);
  const [sortBy, setSortBy] = useState("featured");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // Filter states
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedGenders, setSelectedGenders] = useState<string[]>([]);
  const [selectedMaterials, setSelectedMaterials] = useState<string[]>([]);
  const [selectedThemes, setSelectedThemes] = useState<string[]>([]);
  const [selectedPriceRange, setSelectedPriceRange] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const deferredSearchTerm = useDeferredValue(searchTerm);

  useEffect(() => {
    const categoryParam = searchParams.get("categoria") ?? searchParams.get("category");
    const normalized = categoryParam ? categoryParam.toLowerCase() : "";

    setSelectedCategories((prev) => {
      if (normalized) {
        if (prev.length === 1 && prev[0] === normalized) return prev;
        return [normalized];
      }
      if (prev.length === 0) return prev;
      return [];
    });
  }, [searchParams]);

  useEffect(() => {
    const themeParam =
      searchParams.get("tematica") ??
      searchParams.get("tema") ??
      searchParams.get("theme") ??
      searchParams.get("tag");
    const normalized = themeParam ? slugifyValue(themeParam) : "";

    setSelectedThemes((prev) => {
      if (normalized) {
        if (prev.length === 1 && prev[0] === normalized) return prev;
        return [normalized];
      }
      if (prev.length === 0) return prev;
      return [];
    });
  }, [searchParams]);

  const categoryOptions = useMemo<FilterOption[]>(() => {
    const coreCategories = [
      { value: "anillos", label: "Anillos" },
      { value: "collares", label: "Collares" },
      { value: "dijes", label: "Dijes" },
      { value: "pulseras", label: "Pulseras" },
      { value: "aros", label: "Aros" },
      { value: "relojes", label: "Relojes" },
      { value: "piezas-unicas", label: "Piezas Únicas" },
    ];

    const map = new Map<string, FilterOption>();
    for (const core of coreCategories) {
      map.set(core.value, { value: core.value, label: core.label, count: 0 });
    }

    for (const product of allProducts) {
      const slug = normalizeValue(product.category?.slug || "coleccion");
      const label = product.category?.name || "Colección";
      const current = map.get(slug);
      if (current) {
        current.count = (current.count || 0) + 1;
      } else {
        map.set(slug, { value: slug, label, count: 1 });
      }
    }
    return Array.from(map.values());
  }, [allProducts]);

  const headerData = useMemo(() => {
    if (selectedCategories.includes("relojes")) {
      return {
        title: "Alta Relojería",
        subtitle: "Precisión técnica, distinción y status. Relojes automáticos, cronógrafos y piezas de vanguardia.",
      };
    }
    if (selectedCategories.includes("piezas-unicas")) {
      return {
        title: "Piezas Únicas",
        subtitle: "Oportunidades irrepetibles 1 de 1. Obras maestras de alta joyería concebidas para ser únicas en el mundo.",
      };
    }
    if (selectedCategories.length === 1) {
      const match = categoryOptions.find((c) => c.value === selectedCategories[0]);
      if (match) {
        return {
          title: match.label,
          subtitle: `Explorá nuestra exclusiva selección de ${match.label.toLowerCase()}.`,
        };
      }
    }
    return {
      title: "Nuestra Colección",
      subtitle: "Descubre piezas de vanguardia que reflejan tu estilo personal y distinción atemporal.",
    };
  }, [selectedCategories, categoryOptions]);

  const genderOptions = useMemo<FilterOption[]>(() => {
    const base = [
      { value: "mujer", label: "Mujer" },
      { value: "hombre", label: "Hombre" },
      { value: "unisex", label: "Unisex" },
    ];
    const counts = new Map<string, number>();
    for (const product of allProducts) {
      const normalized = normalizeValue(product.gender || "");
      if (genderValues.has(normalized)) {
        counts.set(normalized, (counts.get(normalized) || 0) + 1);
      }
    }
    return base.map((option) => ({
      ...option,
      count: counts.get(option.value) || 0,
    }));
  }, [allProducts]);

  const materialOptions = useMemo<FilterOption[]>(() => {
    const map = new Map<string, FilterOption>();
    const addMaterial = (raw: string | undefined) => {
      if (!raw) return;
      const value = normalizeValue(raw);
      if (!value || genderValues.has(value)) return;
      const current = map.get(value);
      if (current) {
        current.count = (current.count || 0) + 1;
      } else {
        map.set(value, { value, label: raw.trim(), count: 1 });
      }
    };

    for (const product of allProducts) {
      addMaterial(product.material);
    }

    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [allProducts]);

  const themeOptions = useMemo<FilterOption[]>(() => {
    const map = new Map<string, FilterOption>();
    for (const product of allProducts) {
      for (const tag of product.tags || []) {
        const value = tagToValue(tag);
        if (!value) continue;
        const current = map.get(value);
        if (current) {
          current.count = (current.count || 0) + 1;
        } else {
          map.set(value, { value, label: tag.name.trim(), count: 1 });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [allProducts]);

  const priceRangeOptions = useMemo<FilterOption[]>(() => {
    const ranges = [
      { value: "0-50000", label: "Hasta $50.000" },
      { value: "50000-150000", label: "$50.000 - $150.000" },
      { value: "150000-300000", label: "$150.000 - $300.000" },
      { value: "300000+", label: "M\u00e1s de $300.000" },
    ];

    const counts = new Map<string, number>();
    for (const product of allProducts) {
      const price = product.price;
      if (price <= 50000) counts.set("0-50000", (counts.get("0-50000") || 0) + 1);
      else if (price <= 150000) counts.set("50000-150000", (counts.get("50000-150000") || 0) + 1);
      else if (price <= 300000) counts.set("150000-300000", (counts.get("150000-300000") || 0) + 1);
      else counts.set("300000+", (counts.get("300000+") || 0) + 1);
    }

    return ranges.map((range) => ({
      ...range,
      count: counts.get(range.value) || 0,
    }));
  }, [allProducts]);

  const displayedProducts = useMemo(() => {
    let filtered = [...allProducts];

    if (deferredSearchTerm) {
      filtered = filtered.filter((product) => matchesSearchTerm(product, deferredSearchTerm));
    }

    if (selectedCategories.length > 0) {
      filtered = filtered.filter(product =>
        selectedCategories.includes(normalizeValue(product.category.slug))
      );
    }

    if (selectedGenders.length > 0) {
      filtered = filtered.filter(product =>
        selectedGenders.includes(normalizeValue(product.gender || ""))
      );
    }

    if (selectedMaterials.length > 0) {
      filtered = filtered.filter(product => {
        const normalizedMaterial = product.material ? normalizeValue(product.material) : "";
        const materialMatches = normalizedMaterial
          ? selectedMaterials.some((material) => normalizedMaterial.includes(material))
          : false;
        return materialMatches;
      });
    }

    if (selectedThemes.length > 0) {
      filtered = filtered.filter(product =>
        product.tags?.some(tag => selectedThemes.includes(tagToValue(tag)))
      );
    }

    if (selectedPriceRange) {
      const [minPriceStr, maxPriceStr] = selectedPriceRange.split("-");
      const minPrice = parseInt(minPriceStr, 10);
      const maxPrice = maxPriceStr ? parseInt(maxPriceStr, 10) : Infinity;

      filtered = filtered.filter(product =>
        product.price >= minPrice && product.price <= maxPrice
      );
    }

    return filtered.sort((a, b) => {
      switch (sortBy) {
        case "price-low":
          return a.price - b.price;
        case "price-high":
          return b.price - a.price;
        case "name-asc":
          return a.name.localeCompare(b.name);
        case "name-desc":
          return b.name.localeCompare(a.name);
        case "newest":
          return (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0);
        case "featured":
        default:
          return (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0);
      }
    });
  }, [
    allProducts,
    deferredSearchTerm,
    selectedCategories,
    selectedGenders,
    selectedMaterials,
    selectedThemes,
    selectedPriceRange,
    sortBy,
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearchTerm, selectedCategories, selectedGenders, selectedMaterials, selectedThemes, selectedPriceRange, sortBy]);

  const totalPages = Math.max(1, Math.ceil(displayedProducts.length / itemsPerPage));
  const clampedPage = Math.min(currentPage, totalPages);
  const startIndex = (clampedPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedProducts = displayedProducts.slice(startIndex, endIndex);

  const handleSortChange = (newSort: string) => {
    setSortBy(newSort);
  };

  const handleCategoryChange = (category: string) => {
    setSelectedCategories(prev =>
      prev.includes(category)
        ? prev.filter(c => c !== category)
        : [...prev, category]
    );
  };

  const handleGenderChange = (gender: string) => {
    setSelectedGenders(prev =>
      prev.includes(gender)
        ? prev.filter(g => g !== gender)
        : [...prev, gender]
    );
  };

  const handleMaterialChange = (material: string) => {
    setSelectedMaterials(prev =>
      prev.includes(material)
        ? prev.filter(m => m !== material)
        : [...prev, material]
    );
  };

  const handleThemeChange = (theme: string) => {
    setSelectedThemes(prev =>
      prev.includes(theme)
        ? prev.filter(t => t !== theme)
        : [...prev, theme]
    );
  };

  const handlePriceRangeChange = (range: string) => {
    setSelectedPriceRange(range);
  };

  const handleSearchTermChange = (term: string) => {
    setSearchTerm(term);
  };

  const clearAllFilters = () => {
    setSelectedCategories([]);
    setSelectedGenders([]);
    setSelectedMaterials([]);
    setSelectedThemes([]);
    setSelectedPriceRange("");
    setSearchTerm(""); // Clear search term
    setSortBy("featured"); // Reset sorting as well
  };

  return (
    <div className="min-h-screen bg-transparent text-foreground transition-colors duration-300">
      <div className="container mx-auto px-4 py-8">
        {/* Breadcrumb 
        <nav className="flex items-center space-x-2 text-sm text-muted-foreground mb-8 font-sans">
          <Link href="/">Inicio</Link>
          <span>/</span>
          <span className="text-foreground">Colección</span>
        </nav>*/}

        <div className="flex flex-col lg:flex-row gap-8">
          {/* Filters Sidebar */}
          <ProductFilters
            categoryOptions={categoryOptions}
            selectedCategories={selectedCategories}
            onCategoryChange={handleCategoryChange}
            genderOptions={genderOptions}
            selectedGenders={selectedGenders}
            onGenderChange={handleGenderChange}
            materialOptions={materialOptions}
            selectedMaterials={selectedMaterials}
            onMaterialChange={handleMaterialChange}
            themeOptions={themeOptions}
            selectedThemes={selectedThemes}
            onThemeChange={handleThemeChange}
            priceRangeOptions={priceRangeOptions}
            selectedPriceRange={selectedPriceRange}
            onPriceRangeChange={handlePriceRangeChange}
            searchTerm={searchTerm}
            onSearchTermChange={handleSearchTermChange}
            clearAllFilters={clearAllFilters}
          />

          {/* Main Content */}
          <div className="flex-1">
            <CollectionHeader
              title={headerData.title}
              subtitle={headerData.subtitle}
              totalProducts={displayedProducts.length}
              sortBy={sortBy}
              viewMode={viewMode}
              onSortChange={handleSortChange}
              onViewModeChange={setViewMode}
              className="mb-8"
            />

            <ProductGrid
              products={paginatedProducts}
              loading={loading}
            />

            {!loading && displayedProducts.length > 0 && (
              <div className="mt-10 flex flex-col items-center gap-4">
                <p className="text-sm text-muted-foreground">
                  Mostrando {startIndex + 1}-{Math.min(endIndex, displayedProducts.length)} de {displayedProducts.length} productos
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={clampedPage === 1}
                    className="px-3 py-2 text-sm border border-border rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted text-foreground bg-card transition-colors"
                  >
                    Anterior
                  </button>
                  {Array.from({ length: totalPages }).map((_, index) => {
                    const page = index + 1;
                    const isActive = page === clampedPage;
                    return (
                      <button
                        key={page}
                        onClick={() => setCurrentPage(page)}
                        className={`w-9 h-9 text-sm border rounded-lg transition-colors ${
                          isActive
                            ? "bg-primary text-primary-foreground border-primary"
                            : "border-border text-foreground bg-card hover:bg-muted"
                        }`}
                      >
                        {page}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={clampedPage === totalPages}
                    className="px-3 py-2 text-sm border border-border rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted text-foreground bg-card transition-colors"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Collection() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <CollectionContent />
    </Suspense>
  );
}
