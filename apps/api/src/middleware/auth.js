// apps/api/src/middleware/auth.js
// JWT authentication middleware and permission helpers

import jwt from 'jsonwebtoken';
import { query } from '../database/connection.js';
import { logger } from '../utils/logger.js';

/**
 * Authenticate JWT token middleware
 */
export async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Access token required'
      });
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Get fresh user data to ensure user is still active
    const userResult = await query(`
      SELECT u.id, u.email, u.name, u.is_active,
             tm.tenant_id, tm.role, t.name as tenant_name
      FROM users u
      LEFT JOIN tenant_memberships tm ON u.id = tm.user_id
      LEFT JOIN tenants t ON tm.tenant_id = t.id AND t.deleted_at IS NULL
      WHERE u.id = $1 AND u.deleted_at IS NULL
    `, [decoded.userId]);

    if (userResult.rows.length === 0) {
      return res.status(401).json({
        success: false,
        error: 'User not found'
      });
    }

    const user = userResult.rows[0];

    if (!user.is_active) {
      return res.status(401).json({
        success: false,
        error: 'Account deactivated'
      });
    }

    // Add user info to request object
    req.user = {
      userId: user.id,
      email: user.email,
      name: user.name,
      tenantId: user.tenant_id,
      role: user.role,
      tenantName: user.tenant_name
    };

    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: 'Token expired'
      });
    }
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        error: 'Invalid token'
      });
    }

    logger.error('Authentication middleware error:', error);
    res.status(500).json({
      success: false,
      error: 'Authentication failed'
    });
  }
}

/**
 * Require specific role middleware
 */
export function requireRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    if (!req.user.tenantId) {
      return res.status(403).json({
        success: false,
        error: 'Workspace membership required'
      });
    }

    const userRole = req.user.role;
    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

    if (!roles.includes(userRole)) {
      return res.status(403).json({
        success: false,
        error: `Insufficient permissions. Required: ${roles.join(' or ')}`
      });
    }

    next();
  };
}

/**
 * Require tenant membership middleware
 */
export function requireTenant(req, res, next) {
  if (!req.user || !req.user.tenantId) {
    return res.status(403).json({
      success: false,
      error: 'Workspace membership required'
    });
  }
  next();
}

/**
 * Check if user has permission for specific action
 */
export function hasPermission(userRole, permission) {
  const rolePermissions = {
    owner: [
      'workspace:manage', 'workspace:delete',
      'members:invite', 'members:remove', 'members:change-role',
      'boards:create', 'boards:read', 'boards:update', 'boards:delete', 'boards:share',
      'items:create', 'items:read', 'items:update', 'items:delete',
      'columns:create', 'columns:update', 'columns:delete',
      'automations:create', 'automations:update', 'automations:delete',
      'files:upload', 'files:delete',
      'comments:create', 'comments:update', 'comments:delete'
    ],
    admin: [
      'members:invite',
      'boards:create', 'boards:read', 'boards:update', 'boards:delete', 'boards:share',
      'items:create', 'items:read', 'items:update', 'items:delete',
      'columns:create', 'columns:update', 'columns:delete',
      'automations:create', 'automations:update', 'automations:delete',
      'files:upload', 'files:delete',
      'comments:create', 'comments:update', 'comments:delete'
    ],
    member: [
      'boards:read', 'boards:create', 'boards:update',
      'items:create', 'items:read', 'items:update', 'items:delete',
      'columns:create', 'columns:update',
      'automations:create', 'automations:update',
      'files:upload',
      'comments:create', 'comments:update'
    ],
    viewer: [
      'boards:read',
      'items:read',
      'files:read',
      'comments:read'
    ]
  };

  const permissions = rolePermissions[userRole] || [];
  return permissions.includes(permission);
}

/**
 * Require specific permission middleware
 */
export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    if (!hasPermission(req.user.role, permission)) {
      return res.status(403).json({
        success: false,
        error: `Insufficient permissions. Required: ${permission}`
      });
    }

    next();
  };
}

/**
 * Check if user can access board
 */
export async function checkBoardAccess(userId, boardId, action = 'read') {
  try {
    const result = await query(`
      SELECT b.id, b.permission, b.owner_id, b.tenant_id,
             tm.role as user_role,
             CASE WHEN b.owner_id = $1 THEN true ELSE false END as is_owner
      FROM boards b
      JOIN tenant_memberships tm ON b.tenant_id = tm.tenant_id AND tm.user_id = $1
      WHERE b.id = $2 AND b.deleted_at IS NULL
    `, [userId, boardId]);

    if (result.rows.length === 0) {
      return { hasAccess: false, reason: 'Board not found or no access' };
    }

    const board = result.rows[0];
    const { permission, user_role, is_owner } = board;

    // Owner always has access
    if (is_owner) {
      return { hasAccess: true, role: user_role, isOwner: true };
    }

    // Check based on board permission and user role
    if (permission === 'public') {
      // Public boards: all workspace members can read, members+ can write
      if (action === 'read') return { hasAccess: true, role: user_role };
      if (action === 'write') return { hasAccess: ['owner', 'admin', 'member'].includes(user_role), role: user_role };
    }

    if (permission === 'members') {
      // Members boards: all workspace members can access
      if (action === 'read') return { hasAccess: true, role: user_role };
      if (action === 'write') return { hasAccess: ['owner', 'admin', 'member'].includes(user_role), role: user_role };
    }

    if (permission === 'private') {
      // Private boards: only owner and explicitly granted users
      return { hasAccess: is_owner, role: user_role, isOwner: is_owner };
    }

    return { hasAccess: false, reason: 'Access denied' };
  } catch (error) {
    logger.error('Board access check error:', error);
    return { hasAccess: false, reason: 'Access check failed' };
  }
}

/**
 * Board access middleware
 */
export function requireBoardAccess(action = 'read') {
  return async (req, res, next) => {
    const boardId = req.params.boardId || req.body.boardId;
    
    if (!boardId) {
      return res.status(400).json({
        success: false,
        error: 'Board ID required'
      });
    }

    const access = await checkBoardAccess(req.user.userId, boardId, action);
    
    if (!access.hasAccess) {
      return res.status(403).json({
        success: false,
        error: access.reason || 'Board access denied'
      });
    }

    // Add board access info to request
    req.boardAccess = access;
    next();
  };
}

/**
 * Tenant isolation middleware - ensures data belongs to user's tenant
 */
export function requireTenantIsolation(req, res, next) {
  if (!req.user || !req.user.tenantId) {
    return res.status(403).json({
      success: false,
      error: 'Tenant access required'
    });
  }

  // Add tenant filter to all queries
  req.tenantFilter = { tenantId: req.user.tenantId };
  next();
}

/**
 * Optional authentication middleware (doesn't fail if no token)
 */
export async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];

    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      const userResult = await query(`
        SELECT u.id, u.email, u.name, u.is_active,
               tm.tenant_id, tm.role
        FROM users u
        LEFT JOIN tenant_memberships tm ON u.id = tm.user_id
        WHERE u.id = $1 AND u.deleted_at IS NULL AND u.is_active = true
      `, [decoded.userId]);

      if (userResult.rows.length > 0) {
        const user = userResult.rows[0];
        req.user = {
          userId: user.id,
          email: user.email,
          name: user.name,
          tenantId: user.tenant_id,
          role: user.role
        };
      }
    }

    next();
  } catch (error) {
    // Ignore auth errors for optional auth
    next();
  }
}