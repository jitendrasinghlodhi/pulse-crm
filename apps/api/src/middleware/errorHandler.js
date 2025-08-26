// apps/api/src/middleware/errorHandler.js
// Global error handling middleware

import { logger } from '../utils/logger.js';

/**
 * Global error handler middleware
 */
export function errorHandler(err, req, res, next) {
  let error = { ...err };
  error.message = err.message;

  // Log error
  logger.error(`Error ${err.message}`, {
    error: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.userId,
    requestId: req.requestId
  });

  // PostgreSQL errors
  if (err.code) {
    switch (err.code) {
      case '23505': // Unique violation
        error.message = 'Resource already exists';
        error.statusCode = 409;
        break;
      case '23503': // Foreign key violation
        error.message = 'Referenced resource not found';
        error.statusCode = 400;
        break;
      case '23502': // Not null violation
        error.message = 'Required field missing';
        error.statusCode = 400;
        break;
      case '23514': // Check violation
        error.message = 'Invalid data format';
        error.statusCode = 400;
        break;
      case '42P01': // Undefined table
        error.message = 'Database configuration error';
        error.statusCode = 500;
        break;
      default:
        error.message = 'Database error';
        error.statusCode = 500;
    }
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    error.message = 'Invalid token';
    error.statusCode = 401;
  }

  if (err.name === 'TokenExpiredError') {
    error.message = 'Token expired';
    error.statusCode = 401;
  }

  // Validation errors
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map(val => val.message).join(', ');
    error.message = message;
    error.statusCode = 400;
  }

  // Mongoose cast error
  if (err.name === 'CastError') {
    error.message = 'Invalid resource ID';
    error.statusCode = 400;
  }

  // File upload errors
  if (err.code === 'LIMIT_FILE_SIZE') {
    error.message = 'File too large';
    error.statusCode = 413;
  }

  if (err.code === 'LIMIT_FILE_COUNT') {
    error.message = 'Too many files';
    error.statusCode = 413;
  }

  // Redis errors
  if (err.message && err.message.includes('Redis')) {
    error.message = 'Cache service temporarily unavailable';
    error.statusCode = 503;
  }

  // Rate limiting errors
  if (err.statusCode === 429) {
    error.message = 'Too many requests, please try again later';
  }

  const statusCode = error.statusCode || 500;

  // Response format
  const response = {
    success: false,
    error: error.message || 'Internal server error',
    ...(req.requestId && { requestId: req.requestId })
  };

  // Add error details in development
  if (process.env.NODE_ENV === 'development') {
    response.stack = err.stack;
    response.details = {
      name: err.name,
      code: err.code,
      url: req.url,
      method: req.method
    };
  }

  // Add validation details if available
  if (err.details) {
    response.details = err.details;
  }

  res.status(statusCode).json(response);
}

/**
 * Async error wrapper to catch async route errors
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Custom error class
 */
export class ApiError extends Error {
  constructor(message, statusCode = 500, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.name = 'ApiError';
  }
}

/**
 * Not found handler
 */
export function notFoundHandler(req, res, next) {
  const error = new ApiError(`Route ${req.originalUrl} not found`, 404);
  next(error);
}