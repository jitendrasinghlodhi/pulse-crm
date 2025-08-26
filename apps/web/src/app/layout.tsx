// apps/web/src/app/layout.tsx
// Root layout component with providers and global styles

import { Inter, JetBrains_Mono } from 'next/font/google';
import { Metadata, Viewport } from 'next';
import { Providers } from './providers';
import './globals.css';

// Font optimization
const inter = Inter({
    subsets: ['latin'],
    variable: '--font-inter',
    display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
    subsets: ['latin'],
    variable: '--font-jetbrains-mono',
    display: 'swap',
});

// SEO and metadata
export const metadata: Metadata = {
    title: {
        default: 'CRM Platform - Professional Project Management',
        template: '%s | CRM Platform',
    },
    description: 'A powerful, professional-grade project management platform with real-time collaboration, automation, and file management capabilities.',
    keywords: [
        'project management',
        'CRM',
        'collaboration',
        'task management',
        'team productivity',
        'workflow automation'
    ],
    authors: [{ name: 'CRM Platform Team' }],
    creator: 'CRM Platform',
    publisher: 'CRM Platform',
    formatDetection: {
        email: false,
        address: false,
        telephone: false,
    },
    openGraph: {
        type: 'website',
        siteName: 'CRM Platform',
        title: 'CRM Platform - Professional Project Management',
        description: 'A powerful, professional-grade project management platform with real-time collaboration.',
        locale: 'en_US',
    },
    twitter: {
        card: 'summary_large_image',
        title: 'CRM Platform - Professional Project Management',
        description: 'A powerful, professional-grade project management platform with real-time collaboration.',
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
};

// Viewport configuration
export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    maximumScale: 5,
    userScalable: true,
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#ffffff' },
        { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
    ],
};

interface RootLayoutProps {
    children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
    return (
        <html
            lang="en"
            className={`${inter.variable} ${jetbrainsMono.variable}`}
            suppressHydrationWarning
        >
            <head>
                {/* Preload critical resources */}
                <link rel="preconnect" href="https://fonts.googleapis.com" />
                <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />

                {/* Icons */}
                <link rel="icon" href="/favicon.ico" />
                <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
                <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
                <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
                <link rel="manifest" href="/site.webmanifest" />

                {/* Performance optimization */}
                <meta name="format-detection" content="telephone=no, date=no, email=no, address=no" />

                {/* Security */}
                <meta httpEquiv="X-Content-Type-Options" content="nosniff" />
                <meta httpEquiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
            </head>
            <body
                className="min-h-screen bg-secondary-50 font-sans antialiased"
                suppressHydrationWarning
            >
                <Providers>
                    {/* Skip to main content for accessibility */}
                    <a
                        href="#main-content"
                        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 z-100 px-4 py-2 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
                    >
                        Skip to main content
                    </a>

                    {/* Main application */}
                    <div id="__next" className="relative">
                        {children}
                    </div>

                    {/* Portal containers for modals and overlays */}
                    <div id="modal-root" />
                    <div id="tooltip-root" />
                    <div id="popover-root" />
                </Providers>

                {/* Development tools in development mode */}
                {process.env.NODE_ENV === 'development' && (
                    <script
                        dangerouslySetInnerHTML={{
                            __html: `
                // Console welcome message
                console.log('%cCRM Platform', 'font-size: 20px; font-weight: bold; color: #3b82f6;');
                console.log('%cDevelopment mode active', 'color: #10b981;');
                
                // Performance monitoring
                if (typeof window !== 'undefined' && window.performance) {
                  window.addEventListener('load', () => {
                    setTimeout(() => {
                      const perf = performance.getEntriesByType('navigation')[0];
                      console.log('Page load time:', Math.round(perf.loadEventEnd - perf.fetchStart) + 'ms');
                    }, 0);
                  });
                }
              `,
                        }}
                    />
                )}
            </body>
        </html>
    );
}