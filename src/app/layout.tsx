import type { Metadata } from 'next';
import { Lora, Montserrat } from 'next/font/google';
import { GoogleAnalytics } from '@next/third-parties/google';
import Header from '@/shared/components/Header';
import { Footer } from '@/shared/components/Footer';
import { AuthProvider } from '@/lib/auth/provider';
import { OrganizationStructuredData } from '@/shared/components/OrganizationStructuredData';
import { WhatsAppFloatingButton } from '@/shared/components/WhatsAppFloatingButton';
import './globals.css';

const lora = Lora({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  variable: '--font-lora',
  display: 'swap',
});

const montserrat = Montserrat({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  variable: '--font-montserrat',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Moksha Joyeria - Tienda Oficial',
    template: '%s | Moksha Joyeria'
  },
  description: 'Descubre joyería premium de MOKSHA. Diseños contemporáneos, elegantes y únicos que destacan cada momento especial. Anillos, collares, pulseras y joyas artesanales de alta calidad.',
  keywords: ['joyería', 'joyas', 'anillos', 'collares', 'pulseras', 'oro', 'plata', 'diamantes', 'joyería premium', 'joyería artesanal', 'MOKSHA'],
  authors: [{ name: 'MOKSHA Joyería' }],
  creator: 'MOKSHA Joyería',
  publisher: 'MOKSHA Joyería',
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  metadataBase: new URL('https://mokshajoyeria.com'), // Cambia esto por tu dominio real
  alternates: {
    canonical: '/',
  },
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/moksha-logo.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [
      { url: '/moksha-logo.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    url: 'https://mokshajoyeria.com',
    title: 'Moksha Joyeria - Tienda Oficial',
    description: 'Descubre joyería premium de MOKSHA. Diseños contemporáneos, elegantes y únicos que destacan cada momento especial.',
    siteName: 'Moksha Joyería',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'Moksha Joyeria - Tienda Oficial',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Moksha Joyeria - Tienda Oficial',
    description: 'Descubre joyería premium de MOKSHA. Diseños contemporáneos, elegantes y únicos.',
    images: ['/og-image.jpg'],
    creator: '@moksha_joyeria', // Cambia por tu cuenta de Twitter
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || 'tu-codigo-de-verificacion-google',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const gaId = process.env.NEXT_PUBLIC_GA_ID || process.env.GOOGLE_ANALYTICS_ID;

  return (
    <html
      lang="es"
      className={`dark ${lora.variable} ${montserrat.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem('theme')==='light'){document.documentElement.classList.remove('dark');document.documentElement.classList.add('light');}}catch(e){}`,
          }}
        />
      </head>
      <body>
        <div className="ambient-background" aria-hidden="true" />
        <OrganizationStructuredData />
        <AuthProvider>
          <div className="relative z-10 flex min-h-screen flex-col">
            <Header />
            <main className="flex-1">{children}</main>
            <Footer />
            <WhatsAppFloatingButton
              phoneNumber={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER}
            />
          </div>
        </AuthProvider>
        {gaId && gaId !== 'TU_ID_DE_GA4' && gaId !== 'GA_MEASUREMENT_ID' && (
          <GoogleAnalytics gaId={gaId} />
        )}
      </body>
    </html>
  );
}
