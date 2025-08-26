// apps/web/src/app/providers.tsx
// Application providers for state management, queries, and real-time features

'use client';

import React, { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/components/auth/AuthProvider';
import { SocketProvider } from '@/components/realtime/SocketProvider';
import { ThemeProvider } from '@/components/theme/ThemeProvider';

// Create a client
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Stale time - how long data is considered fresh
      staleTime: 1000 * 60 * 5, // 5 minutes
      // Cache time - how long data stays in cache after becoming stale
      gcTime: 1000 * 60 * 30, // 30 minutes (was cacheTime in v4)
      // Retry configuration
      retry: (failureCount, error: any) => {
        // Don't retry on 4xx errors except 408, 429
        if (error?.status >= 400 && error?.status < 500) {
          if (error.status === 408 || error.status === 429) {
            return failureCount < 3;
          }
          return false;
        }
        // Retry on 5xx errors and network errors
        return failureCount < 3;
      },
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
      // Refetch configuration
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
    },
    mutations: {
      // Global mutation settings
      retry: 1,
      retryDelay: 1000,
    },
  },
});

interface ProvidersProps {
  children: ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        disableTransitionOnChange
      >
        <AuthProvider>
          <SocketProvider>
            {/* Main app content */}
            {children}
            
            {/* Toast notifications */}
            <Toaster
              position="top-right"
              gutter={8}
              containerClassName="!top-4 !right-4"
              toastOptions={{
                // Default toast styling
                className: 'bg-white border border-secondary-200 shadow-medium',
                duration: 4000,
                style: {
                  background: '#ffffff',
                  color: '#1e293b',
                  border: '1px solid #e2e8f0',
                  borderRadius: '0.75rem',
                  fontSize: '14px',
                  fontWeight: '500',
                  padding: '12px 16px',
                  boxShadow: '0 4px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
                },
                // Success toast styling
                success: {
                  iconTheme: {
                    primary: '#22c55e',
                    secondary: '#ffffff',
                  },
                  style: {
                    border: '1px solid #22c55e',
                  },
                },
                // Error toast styling
                error: {
                  iconTheme: {
                    primary: '#ef4444',
                    secondary: '#ffffff',
                  },
                  style: {
                    border: '1px solid #ef4444',
                  },
                  duration: 6000,
                },
                // Loading toast styling
                loading: {
                  iconTheme: {
                    primary: '#3b82f6',
                    secondary: '#ffffff',
                  },
                  style: {
                    border: '1px solid #3b82f6',
                  },
                },
              }}
            />
            
            {/* React Query Devtools (development only) */}
            {process.env.NODE_ENV === 'development' && (
              <ReactQueryDevtools
                initialIsOpen={false}
                position="bottom-left"
                buttonPosition="bottom-left"
              />
            )}
          </SocketProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

// Export query client for use in other components
export { queryClient };