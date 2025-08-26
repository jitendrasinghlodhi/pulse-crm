// apps/web/src/components/ui/Button.tsx
// Reusable button component with variants and states

import React, { ButtonHTMLAttributes, forwardRef } from 'react';
import { motion } from 'framer-motion';
import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  loading?: boolean;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  fullWidth?: boolean;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({
    className,
    variant = 'primary',
    size = 'md',
    loading = false,
    icon,
    iconPosition = 'left',
    fullWidth = false,
    disabled,
    children,
    ...props
  }, ref) => {
    const baseClasses = [
      'inline-flex items-center justify-center font-medium transition-all duration-200',
      'focus:outline-none focus:ring-2 focus:ring-offset-2',
      'disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none',
      'border border-transparent',
    ];

    const variants = {
      primary: [
        'bg-primary-600 text-white shadow-sm',
        'hover:bg-primary-700 hover:shadow-md',
        'focus:ring-primary-500',
        'active:bg-primary-800',
      ],
      secondary: [
        'bg-secondary-100 text-secondary-700 shadow-sm',
        'hover:bg-secondary-200 hover:text-secondary-800',
        'focus:ring-secondary-500',
        'active:bg-secondary-300',
      ],
      ghost: [
        'bg-transparent text-secondary-600',
        'hover:bg-secondary-100 hover:text-secondary-800',
        'focus:ring-secondary-500',
        'active:bg-secondary-200',
      ],
      danger: [
        'bg-error-600 text-white shadow-sm',
        'hover:bg-error-700 hover:shadow-md',
        'focus:ring-error-500',
        'active:bg-error-800',
      ],
      success: [
        'bg-success-600 text-white shadow-sm',
        'hover:bg-success-700 hover:shadow-md',
        'focus:ring-success-500',
        'active:bg-success-800',
      ],
    };

    const sizes = {
      sm: 'px-3 py-2 text-sm rounded-md',
      md: 'px-4 py-2 text-sm rounded-lg',
      lg: 'px-6 py-3 text-base rounded-lg',
      xl: 'px-8 py-4 text-lg rounded-xl',
    };

    const iconSizes = {
      sm: 'h-4 w-4',
      md: 'h-4 w-4',
      lg: 'h-5 w-5',
      xl: 'h-6 w-6',
    };

    const classes = clsx(
      baseClasses,
      variants[variant],
      sizes[size],
      fullWidth && 'w-full',
      className
    );

    const renderIcon = (iconElement: React.ReactNode, position: 'left' | 'right') => {
      if (!iconElement) return null;
      
      const iconClasses = clsx(
        iconSizes[size],
        position === 'left' ? 'mr-2' : 'ml-2'
      );

      return React.cloneElement(iconElement as React.ReactElement, {
        className: iconClasses
      });
    };

    const buttonContent = (
      <>
        {loading && (
          <Loader2 className={clsx(iconSizes[size], 'mr-2 animate-spin')} />
        )}
        {!loading && icon && iconPosition === 'left' && renderIcon(icon, 'left')}
        {children}
        {!loading && icon && iconPosition === 'right' && renderIcon(icon, 'right')}
      </>
    );

    return (
      <motion.button
        ref={ref}
        className={classes}
        disabled={disabled || loading}
        whileTap={{ scale: disabled || loading ? 1 : 0.98 }}
        whileHover={{ scale: disabled || loading ? 1 : 1.02 }}
        transition={{ type: 'spring', stiffness: 400, damping: 17 }}
        {...props}
      >
        {buttonContent}
      </motion.button>
    );
  }
);

Button.displayName = 'Button';

export { Button };