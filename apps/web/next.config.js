/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable React strict mode for better development experience
  reactStrictMode: true,
  
  // Optimize for production builds
  swcMinify: true,
  
  // Configure image optimization
  images: {
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '9000',
        pathname: '/crm-files/**',
      },
      {
        protocol: 'https',
        hostname: '*.gravatar.com',
        pathname: '/avatar/**',
      },
    ],
  },
  
  // API routes configuration
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${process.env.API_URL || 'http://localhost:3001'}/api/:path*`,
      },
    ];
  },
  
  // Environment variables available to client
  env: {
    NEXT_PUBLIC_API_URL: process.env.API_URL || 'http://localhost:3001',
    NEXT_PUBLIC_WS_URL: process.env.REALTIME_URL || 'http://localhost:3002',
    NEXT_PUBLIC_APP_NAME: process.env.APP_NAME || 'CRM Platform',
  },
  
  // Webpack configuration
  webpack: (config, { buildId, dev, isServer, defaultLoaders, webpack }) => {
    // Optimize bundle size
    if (!dev && !isServer) {
      config.optimization.splitChunks.cacheGroups = {
        ...config.optimization.splitChunks.cacheGroups,
        commons: {
          name: 'commons',
          chunks: 'all',
          minChunks: 2,
          enforce: true,
          priority: 10,
        },
        vendor: {
          name: 'vendor',
          chunks: 'all',
          test: /[\\/]node_modules[\\/]/,
          priority: 20,
          enforce: true,
        },
      };
    }
    
    return config;
  },
  
  // Headers for security and performance
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
    ];
  },
  
  // Enable experimental features
  experimental: {
    // Enable app directory
    appDir: true,
    // Optimize server components
    serverComponentsExternalPackages: ['@prisma/client'],
  },
  
  // Typescript configuration
  typescript: {
    // Dangerously allow production builds to successfully complete even if your project has type errors
    // ignoreBuildErrors: false,
  },
  
  // ESLint configuration
  eslint: {
    // Directories to run ESLint on during production builds
    dirs: ['src'],
  },
  
  // Output configuration for production
  output: process.env.NODE_ENV === 'production' ? 'standalone' : undefined,
  
  // Power by header
  poweredByHeader: false,
  
  // Compression
  compress: true,
};

module.exports = nextConfig;