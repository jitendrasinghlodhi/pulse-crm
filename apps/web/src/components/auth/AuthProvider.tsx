// apps/web/src/components/auth/AuthProvider.tsx
// Authentication context and provider for managing user state

'use client';

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Cookies from 'js-cookie';
import { toast } from 'react-hot-toast';
import { api } from '@/lib/api';

// Types
interface User {
  id: string;
  email: string;
  name: string;
  avatar?: string;
  createdAt: string;
  lastLoginAt?: string;
}

interface Tenant {
  id: string;
  name: string;
  slug: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
}

interface AuthContextType {
  // State
  user: User | null;
  tenant: Tenant | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  
  // Actions
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string, workspaceName?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  updateUser: (userData: Partial<User>) => void;
}

// Create context
const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Hook to use auth context
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

// Auth provider component
interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  // Public routes that don't require authentication
  const publicRoutes = ['/auth/login', '/auth/register', '/auth/forgot-password'];
  const isPublicRoute = publicRoutes.includes(pathname);

  // Check if user is authenticated
  const isAuthenticated = !!user;

  // Initialize auth state
  useEffect(() => {
    initializeAuth();
  }, []);

  // Redirect logic
  useEffect(() => {
    if (!isLoading) {
      if (!isAuthenticated && !isPublicRoute) {
        // Redirect to login if not authenticated and trying to access protected route
        router.push('/auth/login');
      } else if (isAuthenticated && isPublicRoute) {
        // Redirect to dashboard if authenticated and on public route
        router.push('/');
      }
    }
  }, [isAuthenticated, isLoading, isPublicRoute, pathname, router]);

  async function initializeAuth() {
    try {
      const accessToken = Cookies.get('accessToken');
      
      if (!accessToken) {
        setIsLoading(false);
        return;
      }

      // Set auth header for API calls
      api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;

      // Get current user
      const response = await api.get('/auth/me');
      
      if (response.data.success) {
        setUser(response.data.data.user);
        setTenant(response.data.data.tenant);
      }
    } catch (error: any) {
      console.error('Auth initialization failed:', error);
      
      // Clear invalid tokens
      Cookies.remove('accessToken');
      Cookies.remove('refreshToken');
      delete api.defaults.headers.common['Authorization'];
    } finally {
      setIsLoading(false);
    }
  }

  async function login(email: string, password: string) {
    try {
      const response = await api.post('/auth/login', {
        email,
        password,
      });

      if (response.data.success) {
        const { user, tenant, accessToken, refreshToken } = response.data.data;
        
        // Store tokens
        Cookies.set('accessToken', accessToken, { expires: 1 }); // 1 day
        Cookies.set('refreshToken', refreshToken, { expires: 7 }); // 7 days
        
        // Set auth header
        api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
        
        // Update state
        setUser(user);
        setTenant(tenant);
        
        // Show success message
        toast.success(`Welcome back, ${user.name}!`);
        
        // Redirect to dashboard
        router.push('/');
      } else {
        throw new Error(response.data.error || 'Login failed');
      }
    } catch (error: any) {
      const message = error.response?.data?.error || error.message || 'Login failed';
      toast.error(message);
      throw error;
    }
  }

  async function register(
    email: string, 
    password: string, 
    name: string, 
    workspaceName?: string
  ) {
    try {
      const response = await api.post('/auth/register', {
        email,
        password,
        name,
        workspaceName,
      });

      if (response.data.success) {
        const { user, tenant, accessToken, refreshToken } = response.data.data;
        
        // Store tokens
        Cookies.set('accessToken', accessToken, { expires: 1 });
        Cookies.set('refreshToken', refreshToken, { expires: 7 });
        
        // Set auth header
        api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
        
        // Update state
        setUser(user);
        setTenant(tenant);
        
        // Show success message
        toast.success(`Welcome to CRM Platform, ${user.name}!`);
        
        // Redirect to dashboard
        router.push('/');
      } else {
        throw new Error(response.data.error || 'Registration failed');
      }
    } catch (error: any) {
      const message = error.response?.data?.error || error.message || 'Registration failed';
      toast.error(message);
      throw error;
    }
  }

  async function logout() {
    try {
      // Call logout endpoint
      await api.post('/auth/logout');
    } catch (error) {
      // Ignore logout errors - still clear local state
      console.error('Logout API call failed:', error);
    } finally {
      // Clear tokens and state
      Cookies.remove('accessToken');
      Cookies.remove('refreshToken');
      delete api.defaults.headers.common['Authorization'];
      
      setUser(null);
      setTenant(null);
      
      toast.success('Logged out successfully');
      router.push('/auth/login');
    }
  }

  async function refreshAuth() {
    try {
      const refreshToken = Cookies.get('refreshToken');
      
      if (!refreshToken) {
        throw new Error('No refresh token available');
      }

      const response = await api.post('/auth/refresh', {
        refreshToken,
      });

      if (response.data.success) {
        const { accessToken, refreshToken: newRefreshToken } = response.data.data;
        
        // Update tokens
        Cookies.set('accessToken', accessToken, { expires: 1 });
        Cookies.set('refreshToken', newRefreshToken, { expires: 7 });
        
        // Set auth header
        api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
        
        return true;
      } else {
        throw new Error('Token refresh failed');
      }
    } catch (error) {
      console.error('Token refresh failed:', error);
      
      // Clear invalid tokens and logout
      await logout();
      return false;
    }
  }

  function updateUser(userData: Partial<User>) {
    if (user) {
      setUser({ ...user, ...userData });
    }
  }

  // Set up API interceptor for token refresh
  useEffect(() => {
    const interceptor = api.interceptors.response.use(
      (response) => response,
      async (error) => {
        const originalRequest = error.config;
        
        if (error.response?.status === 401 && !originalRequest._retry) {
          originalRequest._retry = true;
          
          const refreshSuccess = await refreshAuth();
          
          if (refreshSuccess) {
            // Retry the original request with new token
            return api(originalRequest);
          }
        }
        
        return Promise.reject(error);
      }
    );

    return () => {
      api.interceptors.response.eject(interceptor);
    };
  }, []);

  const value: AuthContextType = {
    user,
    tenant,
    isLoading,
    isAuthenticated,
    login,
    register,
    logout,
    refreshAuth,
    updateUser,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}