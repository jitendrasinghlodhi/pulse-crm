// apps/api/src/database/migrate.js
// Database migration script - creates all tables and initial data

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { connectDatabase, query, disconnectDatabase } from './connection.js';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Run database migrations
 */
async function runMigrations() {
  try {
    logger.info('Starting database migration...');
    
    // Connect to database
    await connectDatabase();

    // Read and execute schema
    const schemaPath = join(__dirname, '../../../../database/schema.sql');
    const schemaSQL = readFileSync(schemaPath, 'utf8');
    
    // Split SQL into individual statements
    const statements = schemaSQL
      .split(';')
      .map(stmt => stmt.trim())
      .filter(stmt => stmt.length > 0 && !stmt.startsWith('--'));

    logger.info(`Executing ${statements.length} migration statements...`);

    // Execute each statement
    for (let i = 0; i < statements.length; i++) {
      const statement = statements[i];
      
      try {
        await query(statement);
        logger.debug(`Migration statement ${i + 1}/${statements.length} executed`);
      } catch (error) {
        // Skip if extension already exists or table already exists
        if (error.code === '42710' || error.code === '42P07' || error.code === '42P06') {
          logger.debug(`Skipping statement ${i + 1} (already exists): ${error.message}`);
          continue;
        }
        throw error;
      }
    }

    logger.info('Database migration completed successfully');
    
  } catch (error) {
    logger.error('Migration failed:', error);
    throw error;
  } finally {
    await disconnectDatabase();
  }
}

/**
 * Check if migration is needed
 */
async function checkMigrationNeeded() {
  try {
    await connectDatabase();
    
    // Try to query users table
    const result = await query('SELECT COUNT(*) FROM users LIMIT 1');
    logger.info('Database appears to be already migrated');
    return false;
    
  } catch (error) {
    if (error.code === '42P01') { // relation does not exist
      logger.info('Database migration needed');
      return true;
    }
    throw error;
  } finally {
    await disconnectDatabase();
  }
}

/**
 * Seed database with initial data
 */
async function seedDatabase() {
  try {
    logger.info('Starting database seeding...');
    
    await connectDatabase();

    // Read and execute seed data
    const seedPath = join(__dirname, '../../../../database/seed.sql');
    const seedSQL = readFileSync(seedPath, 'utf8');
    
    // Split SQL into individual statements
    const statements = seedSQL
      .split(';')
      .map(stmt => stmt.trim())
      .filter(stmt => stmt.length > 0 && !stmt.startsWith('--'));

    logger.info(`Executing ${statements.length} seed statements...`);

    // Execute each statement
    for (let i = 0; i < statements.length; i++) {
      const statement = statements[i];
      
      try {
        await query(statement);
        logger.debug(`Seed statement ${i + 1}/${statements.length} executed`);
      } catch (error) {
        // Skip duplicate key errors
        if (error.code === '23505') {
          logger.debug(`Skipping statement ${i + 1} (duplicate key): ${error.message}`);
          continue;
        }
        throw error;
      }
    }

    logger.info('Database seeding completed successfully');
    
  } catch (error) {
    logger.error('Seeding failed:', error);
    throw error;
  } finally {
    await disconnectDatabase();
  }
}

/**
 * Reset database (drop all tables and recreate)
 */
async function resetDatabase() {
  try {
    logger.info('Starting database reset...');
    
    await connectDatabase();

    // Drop all tables in correct order (reverse dependency order)
    const dropStatements = [
      'DROP TABLE IF EXISTS automation_logs CASCADE',
      'DROP TABLE IF EXISTS automations CASCADE',
      'DROP TABLE IF EXISTS activity_logs CASCADE',
      'DROP TABLE IF EXISTS notifications CASCADE',
      'DROP TABLE IF EXISTS board_views CASCADE',
      'DROP TABLE IF EXISTS file_attachments CASCADE',
      'DROP TABLE IF EXISTS comments CASCADE',
      'DROP TABLE IF EXISTS items CASCADE',
      'DROP TABLE IF EXISTS columns CASCADE',
      'DROP TABLE IF EXISTS groups CASCADE',
      'DROP TABLE IF EXISTS boards CASCADE',
      'DROP TABLE IF EXISTS tenant_memberships CASCADE',
      'DROP TABLE IF EXISTS tenants CASCADE',
      'DROP TABLE IF EXISTS users CASCADE',
      'DROP FUNCTION IF EXISTS update_updated_at_column() CASCADE'
    ];

    for (const statement of dropStatements) {
      try {
        await query(statement);
        logger.debug(`Executed: ${statement}`);
      } catch (error) {
        // Ignore if table doesn't exist
        if (error.code !== '42P01') {
          logger.warn(`Drop statement failed: ${statement}`, error);
        }
      }
    }

    logger.info('Database reset completed. Run migration to recreate tables.');
    
  } catch (error) {
    logger.error('Database reset failed:', error);
    throw error;
  } finally {
    await disconnectDatabase();
  }
}

/**
 * Get database status
 */
async function getDatabaseStatus() {
  try {
    await connectDatabase();
    
    const tables = [
      'users', 'tenants', 'tenant_memberships', 'boards', 'groups',
      'columns', 'items', 'comments', 'file_attachments', 'board_views',
      'automations', 'automation_logs', 'notifications', 'activity_logs'
    ];

    const status = {};
    
    for (const table of tables) {
      try {
        const result = await query(`SELECT COUNT(*) as count FROM ${table}`);
        status[table] = {
          exists: true,
          count: parseInt(result.rows[0].count)
        };
      } catch (error) {
        status[table] = {
          exists: false,
          error: error.message
        };
      }
    }

    return status;
    
  } catch (error) {
    logger.error('Failed to get database status:', error);
    return { error: error.message };
  } finally {
    await disconnectDatabase();
  }
}

// Command line interface
async function main() {
  const command = process.argv[2];

  try {
    switch (command) {
      case 'migrate':
        await runMigrations();
        break;
        
      case 'seed':
        await seedDatabase();
        break;
        
      case 'setup':
        const needsMigration = await checkMigrationNeeded();
        if (needsMigration) {
          await runMigrations();
        }
        await seedDatabase();
        break;
        
      case 'reset':
        await resetDatabase();
        break;
        
      case 'status':
        const status = await getDatabaseStatus();
        console.log('Database Status:');
        console.table(status);
        break;
        
      default:
        console.log('Available commands:');
        console.log('  migrate  - Run database migrations');
        console.log('  seed     - Seed database with sample data');
        console.log('  setup    - Migrate and seed (full setup)');
        console.log('  reset    - Drop all tables');
        console.log('  status   - Show database status');
        console.log('');
        console.log('Usage: node migrate.js <command>');
        process.exit(1);
    }
    
    logger.info(`Database ${command} operation completed successfully`);
    process.exit(0);
    
  } catch (error) {
    logger.error(`Database ${command} operation failed:`, error);
    process.exit(1);
  }
}

// Run if called directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

export {
  runMigrations,
  seedDatabase,
  resetDatabase,
  getDatabaseStatus,
  checkMigrationNeeded
};