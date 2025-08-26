-- database/init.sql
-- Database initialization script - runs automatically when PostgreSQL starts
-- This file is mounted in docker-compose.yml

-- Create database if it doesn't exist
SELECT 'CREATE DATABASE crm_platform'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'crm_platform')\gexec

-- Connect to the database
\c crm_platform

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Create basic schema (will be expanded by migration scripts)
\echo 'Database initialized successfully'