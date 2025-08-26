// apps/web/src/components/ui/Input.tsx
// Reusable input component with validation and states

import React, { InputHTMLAttributes, forwardRef } from 'react';
import { clsx } from 'clsx';
import { ExclamationCircleIcon, CheckCircleIcon } from '@heroicons/react/24/outline';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: string;
  success?: string;
  label?: string;
  hint?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({
    className,
    error,
    success,
    label,
    hint,
    leftIcon,
    rightIcon,
    fullWidth = true,
    disabled,
    id,
    ...props
  }, ref) => {
    const inputId = id || `input-${Math.random().toString(36).substr(2, 9)}`;
    
    const baseClasses = [
      'block px-3 py-2 border rounded-lg shadow-sm text-sm',
      'placeholder:text-secondary-400',
      'focus:outline-none focus:ring-2 focus:ring-offset-0',
      'transition-all duration-200',
      'disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-secondary-50',
    ];

    const stateClasses = {
      default: [
        'border-secondary-300 text-secondary-900',
        'focus:border-primary-500 focus:ring-primary-500',
        'hover:border-secondary-400',
      ],
      error: [
        'border-error-300 text-error-900',
        'focus:border-error-500 focus:ring-error-500',
        'bg-error-50',
      ],
      success: [
        'border-success-300 text-success-900', 
        'focus:border-success-500 focus:ring-success-500',
        'bg-success-50',
      ],
    };

    const getStateClasses = () => {
      if (error) return stateClasses.error;
      if (success) return stateClasses.success;
      return stateClasses.default;
    };

    const inputClasses = clsx(
      baseClasses,
      getStateClasses(),
      leftIcon && 'pl-10',
      rightIcon && 'pr-10',
      fullWidth && 'w-full',
      className
    );

    const renderMessage = () => {
      if (error) {
        return (
          <div className="mt-1 flex items-center text-sm text-error-600">
            <ExclamationCircleIcon className="h-4 w-4 mr-1 flex-shrink-0" />
            {error}
          </div>
        );
      }
      
      if (success) {
        return (
          <div className="mt-1 flex items-center text-sm text-success-600">
            <CheckCircleIcon className="h-4 w-4 mr-1 flex-shrink-0" />
            {success}
          </div>
        );
      }
      
      if (hint) {
        return <div className="mt-1 text-sm text-secondary-500">{hint}</div>;
      }
      
      return null;
    };

    return (
      <div className={clsx(fullWidth && 'w-full')}>
        {/* Label */}
        {label && (
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-secondary-700 mb-2"
          >
            {label}
          </label>
        )}
        
        {/* Input Container */}
        <div className="relative">
          {/* Left Icon */}
          {leftIcon && (
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <div className="h-5 w-5 text-secondary-400">
                {leftIcon}
              </div>
            </div>
          )}
          
          {/* Input Field */}
          <input
            ref={ref}
            id={inputId}
            className={inputClasses}
            disabled={disabled}
            {...props}
          />
          
          {/* Right Icon */}
          {rightIcon && (
            <div className="absolute inset-y-0 right-0 pr-3 flex items-center">
              <div className="h-5 w-5 text-secondary-400">
                {rightIcon}
              </div>
            </div>
          )}
          
          {/* Auto Error/Success Icons */}
          {!rightIcon && (error || success) && (
            <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
              {error && (
                <ExclamationCircleIcon className="h-5 w-5 text-error-400" />
              )}
              {success && (
                <CheckCircleIcon className="h-5 w-5 text-success-400" />
              )}
            </div>
          )}
        </div>
        
        {/* Message */}
        {renderMessage()}
      </div>
    );
  }
);

Input.displayName = 'Input';

export { Input };