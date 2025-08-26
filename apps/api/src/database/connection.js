// apps/api/src/database/connection.js
// PostgreSQL database connection and query utilities

import pg from 'pg';
import { createClient } from 'redis';
import dotenv from 'dotenv';
import { logger } from '../utils/logger.js';

dotenv.config();

const { Pool } = pg;

// PostgreSQL connection pool
let pgPool = null;

// Redis client
let redisClient = null;

// Database configuration
const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || 'crm_platform',
  user: process.env.DB_USER || 'crm_user',
  password: process.env.DB_PASS || 'crm_pass123',
  max: 20, // Maximum number of clients in the pool
  idleTimeoutMillis: 30000, // Close idle clients after 30 seconds
  connectionTimeoutMillis: 2000, // Return an error after 2 seconds if connection could not be established
  maxUses: 7500, // Close (and replace) a connection after it has been used 7500 times
};

// Redis configuration
const redisConfig = {
  url: process.env.REDIS_URL || 'redis://localhost:6379',
  retry_strategy: (options) => {
    if (options.error && options.error.code === 'ECONNREFUSED') {
      return new Error('The Redis server refused the connection');
    }
    if (options.total_retry_time > 1000 * 60 * 60) {
      return new Error('Retry time exhausted');
    }
    if (options.attempt > 10) {
      return undefined;
    }
    return Math.min(options.attempt * 100, 3000);
  }
};

/**
 * Connect to PostgreSQL database
 */
export async function connectDatabase() {
  try {
    if (!pgPool) {
      pgPool = new Pool(dbConfig);
      
      // Test connection
      const client = await pgPool.connect();
      const result = await client.query('SELECT NOW()');
      client.release();
      
      logger.info('PostgreSQL connected successfully at', result.rows[0].now);
      
      // Handle pool errors
      pgPool.on('error', (err, client) => {
        logger.error('Unexpected error on idle client:', err);
      });
    }
    
    // Connect to Redis
    if (!redisClient) {
      redisClient = createClient(redisConfig);
      
      redisClient.on('error', (err) => {
        logger.error('Redis Client Error:', err);
      });
      
      redisClient.on('connect', () => {
        logger.info('Redis connected successfully');
      });
      
      redisClient.on('reconnecting', () => {
        logger.warn('Redis reconnecting...');
      });
      
      await redisClient.connect();
    }
    
    return { pgPool, redisClient };
  } catch (error) {
    logger.error('Database connection failed:', error);
    throw error;
  }
}

/**
 * Disconnect from databases
 */
export async function disconnectDatabase() {
  const promises = [];
  
  if (pgPool) {
    promises.push(pgPool.end().then(() => {
      pgPool = null;
      logger.info('PostgreSQL pool closed');
    }));
  }
  
  if (redisClient && redisClient.isOpen) {
    promises.push(redisClient.quit().then(() => {
      redisClient = null;
      logger.info('Redis connection closed');
    }));
  }
  
  await Promise.all(promises);
}

/**
 * Execute a PostgreSQL query
 */
export async function query(text, params = []) {
  const start = Date.now();
  
  try {
    if (!pgPool) {
      throw new Error('Database not connected. Call connectDatabase() first.');
    }
    
    const result = await pgPool.query(text, params);
    const duration = Date.now() - start;
    
    // Log slow queries (> 100ms)
    if (duration > 100) {
      logger.warn('Slow query executed', {
        duration,
        query: text.substring(0, 100),
        rowCount: result.rowCount
      });
    }
    
    return result;
  } catch (error) {
    const duration = Date.now() - start;
    logger.error('Database query error', {
      duration,
      query: text.substring(0, 100),
      params: params.length,
      error: error.message
    });
    throw error;
  }
}

/**
 * Execute a transaction
 */
export async function transaction(callback) {
  const client = await pgPool.connect();
  
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Get Redis client
 */
export function getRedisClient() {
  if (!redisClient || !redisClient.isOpen) {
    throw new Error('Redis not connected. Call connectDatabase() first.');
  }
  return redisClient;
}

/**
 * Cache helper functions
 */
export const cache = {
  /**
   * Get cached data
   */
  async get(key) {
    try {
      const client = getRedisClient();
      const data = await client.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      logger.error('Cache get error:', error);
      return null;
    }
  },
  
  /**
   * Set cached data with TTL
   */
  async set(key, data, ttlSeconds = 3600) {
    try {
      const client = getRedisClient();
      await client.setEx(key, ttlSeconds, JSON.stringify(data));
      return true;
    } catch (error) {
      logger.error('Cache set error:', error);
      return false;
    }
  },
  
  /**
   * Delete cached data
   */
  async del(key) {
    try {
      const client = getRedisClient();
      await client.del(key);
      return true;
    } catch (error) {
      logger.error('Cache delete error:', error);
      return false;
    }
  },
  
  /**
   * Delete cached data by pattern
   */
  async delPattern(pattern) {
    try {
      const client = getRedisClient();
      const keys = await client.keys(pattern);
      if (keys.length > 0) {
        await client.del(keys);
      }
      return keys.length;
    } catch (error) {
      logger.error('Cache delete pattern error:', error);
      return 0;
    }
  }
};

/**
 * Database health check
 */
export async function healthCheck() {
  try {
    // Check PostgreSQL
    const pgResult = await query('SELECT 1 as healthy');
    const pgHealthy = pgResult.rows[0].healthy === 1;
    
    // Check Redis
    const redisClient = getRedisClient();
    await redisClient.ping();
    
    return {
      postgres: pgHealthy,
      redis: true,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    logger.error('Database health check failed:', error);
    return {
      postgres: false,
      redis: false,
      error: error.message,
      timestamp: new Date().toISOString()
    };
  }
}

// Export pool for direct access if needed
export { pgPool, redisClient };