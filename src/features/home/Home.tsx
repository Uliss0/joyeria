"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { ArrowRight, Shield, Truck, Headphones } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductCarousel } from "@/shared/components/ProductCarousel";
import { BannerCarousel } from "@/shared/components/BannerCarousel";
import dynamic from "next/dynamic";

const InstagramFeedSection = dynamic(() => import("./components/InstagramFeedSection").then((mod) => mod.InstagramFeedSection), { ssr: false });
const TestimonialsSection = dynamic(() => import("./components/TestimonialsSection").then((mod) => mod.TestimonialsSection), { ssr: false });
import { UniquePiecesSection } from "./components/UniquePiecesSection";
import { WatchesSection } from "./components/WatchesSection";
import { CategoriesShowcase } from "./components/CategoriesShowcase";
import { CuratedAtelierSection } from "./components/CuratedAtelierSection";

// Definición de la interfaz Product (copiada de ProductGrid para asegurar compatibilidad)
interface Product {
  id: string;
  name: string;
  slug: string;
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
    color?: string;
  }>;
  createdAt?: string; // Add createdAt property
}

// Mock data - replace with API call


const mockProducts: Product[] = [
  {
    id: "1",
    name: "Anillo Clásico de Oro",
    slug: "anillo-clasico-oro",
    price: 85000,
    images: [{ url: "https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=400&h=400&fit=crop", alt: "Anillo clásico de oro", isMain: true }],
    category: { name: "Anillos", slug: "anillos" },
    isFeatured: true,
  },
  {
    id: "2",
    name: "Collar Minimalista",
    slug: "collar-minimalista",
    price: 45000,
    images: [{ url: "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?w=400&h=400&fit=crop", alt: "Collar minimalista", isMain: true }],
    category: { name: "Collares", slug: "collares" },
    isFeatured: true,
  },
];

export default function Home() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const fetchNewest = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/products?sort=newest&limit=6', { cache: 'no-store' });
        if (!res.ok) throw new Error('Failed to fetch newest products');
        const data = await res.json();
        if (mounted) {
          if (data?.products && data.products.length > 0) setProducts(data.products);
          else setProducts(mockProducts);
        }
      } catch (e) {
        console.error('Error fetching newest products:', e);
        if (mounted) setProducts(mockProducts);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    fetchNewest();
    return () => { mounted = false; };
  }, []);

  return (
    <main className="min-h-screen">
      {/* Hero Section */}
      <section className="relative h-[calc(100vh-4rem)] flex items-center justify-center overflow-hidden">
        {/* Background Video */}
        <video
          autoPlay
          //loop
          muted
          playsInline
          className="absolute inset-0 w-full h-full object-cover z-0 opacity-80" // Ajusta la opacidad si es necesario
        >
          <source src="/videos/presentacionreverse.mp4" type="video/mp4" />
          Tu navegador no soporta la etiqueta de video.
        </video>

        <div className="absolute inset-0 bg-black/30 z-10"></div> {/* Overlay para oscurecer el video y mejorar legibilidad */}

        <div className="container relative z-20 mx-auto px-4 text-center text-white">
          <motion.div
          //invertir el lugar de salida
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.5, ease: "easeOut", delay: 2.0, }}
            className="max-w-4xl mx-auto"
          >
           {/* <h1 className="text-5xl md:text-7xl lg:text-8xl font-serif font-light leading-tight mb-6 drop-shadow-lg text-amber-200">
              MOKSHA
            </h1>*/}
            {/*Logo arriba del video */}
            
            <img
  src="/moksha3.png"
  alt="MOKSHA Joyería Premium"
  className="mb-10 max-w-full sm:max-w-md md:max-w-xl mx-auto w-full h-auto drop-shadow-lg [transform:rotateZ(0.01deg)]"
/>
{/*
            <p className="text-xl md:text-2xl mb-8 max-w-2xl mx-auto font-sans drop-shadow-md">
              Donde cada joya cuenta una historia.
            </p>*/}

            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <Link href="/coleccion">
                <Button size="lg" className="btn-gold shadow-lg hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1">
                  Explorar Colección
                  <ArrowRight className="ml-2 w-5 h-5" />
                </Button>
              </Link>
              
              <Link href="#novedades">
                <Button
                  variant="outline"
                  size="lg"
                  className="bg-transparent border-white text-white hover:bg-white hover:text-gray-900 transition-colors duration-300"
                >
                  Ver Novedades
                </Button>
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      

      {/* Shop by Category - Horizontal Visual Grid */}
      <CategoriesShowcase />

      {/* Product Carousel Section - Popular Products */}
      <ProductCarousel
        id="novedades"
        title="Novedades"
        subtitle="Las joyas más recientes de nuestra colección."
        products={products}
        loading={loading}
        className="hero-fade py-16"
      />
      {/* Banner carousel*/} 
      <BannerCarousel className="py-10" />

      {/* Curated Atelier Module - Collares, Dijes y Aros */}
      <CuratedAtelierSection />
      
      {/* Unique Pieces Showcase Section - Alta Joyería 1 de 1 */}
      <UniquePiecesSection />

      {/* Value Proposition Section */}
      <section className="py-16 bg-transparent">
        <div className="container mx-auto px-4">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.2 }}
            viewport={{ once: true }}
            className="text-center max-w-3xl mx-auto"
          >
            <h2 className="text-4xl md:text-5xl font-serif font-light text-foreground mb-6 leading-snug">
              Diseño Exquisito. Artesanía Inigualable.
            </h2>
            <p className="text-lg md:text-xl text-muted-foreground font-sans leading-relaxed">
              Cada pieza de MOKSHA es una obra de arte, meticulosamente diseñada
              y elaborada para capturar la esencia de la elegancia y la belleza atemporal.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Watches Section - Haute Horlogerie & Status */}
      <WatchesSection />

      

      {/* Trust Indicators */}
      <section className="py-16 bg-transparent">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 text-center">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
              viewport={{ once: true }}
              className="flex flex-col items-center p-6 rounded-xl bg-card shadow-sm hover:shadow-md transition-shadow"
              style={{ boxShadow: "0 2px 12px rgba(164,122,74,0.10)" }}
            >
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center mb-4 trust-icon-bg"
              >
                <Shield className="w-8 h-8" />
              </div>
              <h3 className="font-serif text-xl font-semibold text-foreground mb-2">Pagos Seguros</h3>
              <p className="text-muted-foreground text-sm font-sans">
                Transacciones protegidas con encriptación de nivel bancario.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              viewport={{ once: true }}
              className="flex flex-col items-center p-6 rounded-xl bg-card shadow-sm hover:shadow-md transition-shadow"
              style={{ boxShadow: "0 2px 12px rgba(164,122,74,0.10)" }}
            >
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center mb-4 trust-icon-bg"
              >
                <Truck className="w-8 h-8" />
              </div>
              <h3 className="font-serif text-xl font-semibold text-foreground mb-2">Envíos Rápidos</h3>
              <p className="text-muted-foreground text-sm font-sans">
                Entrega eficiente y seguimiento detallado hasta tu puerta.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.3 }}
              viewport={{ once: true }}
              className="flex flex-col items-center p-6 rounded-xl bg-card shadow-sm hover:shadow-md transition-shadow"
              style={{ boxShadow: "0 2px 12px rgba(164,122,74,0.10)" }}
            >
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center mb-4 trust-icon-bg"
              >
                <Headphones className="w-8 h-8" />
              </div>
              <h3 className="font-serif text-xl font-semibold text-foreground mb-2">Soporte Premium</h3>
              <p className="text-muted-foreground text-sm font-sans">
                Atención al cliente dedicada para una experiencia sin igual.
              </p>
            </motion.div>
          </div>
        </div>
      </section>



      {/* Instagram Feed Section - Novedades */}
      <InstagramFeedSection className="py-16" />

      
     


      {/* Testimonials */}
      <TestimonialsSection />

      {/* Call to Action */}
      <section className="cta-section py-24">
        {/* Shimmer decoration */}
        <div className="cta-shimmer" aria-hidden="true" />
        {/* Floating gold orb */}
        <div
          className="absolute right-[12%] top-[18%] w-56 h-56 rounded-full pointer-events-none z-0"
          style={{
            background: "radial-gradient(circle, rgba(212,178,125,0.13) 0%, transparent 70%)",
            animation: "float-orb 7s ease-in-out infinite",
          }}
          aria-hidden="true"
        />
        <div className="container relative z-10 mx-auto px-4 text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="max-w-3xl mx-auto"
          >
            <p className="admin-kicker mb-4">Colección exclusiva</p>
            <h2 className="text-4xl md:text-5xl font-serif font-light mb-8 leading-snug">
              Descubre tu Próxima Joya Atemporal
            </h2>
            <p className="cta-body-text text-xl md:text-2xl mb-10 font-sans leading-relaxed">
              Explora nuestra colección exclusiva y encuentra esa pieza
              única que te acompañará en cada momento especial.
            </p>
            <Link href="/coleccion">
              <Button
                size="lg"
                className="btn-gold shadow-lg hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1"
              >
                Ver Colección Completa
                <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            </Link>
          </motion.div>
        </div>
      </section>

    </main>
  );
}
