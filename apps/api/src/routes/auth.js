// apps/api/src/routes/auth.js
// Authentication routes: register, login, refresh token, logout

import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { body, validationResult } from 'express-validator';
import rateLimit from 'express-rate-limit';
import { query, transaction } from '../database/connection.js';
import { logger } from '../utils/logger.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// Rate limiting for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Limit each IP to 10 requests per windowMs
  message: {
    success: false,
    error: 'Too many authentication attempts, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Apply rate limiting to sensitive auth routes
router.use(['/login', '/register'], authLimiter);

/**
 * Generate JWT tokens
 */
function generateTokens(userId, email, tenantId = null, role = null) {
  const payload = { userId, email, tenantId, role };
  
  const accessToken = jwt.sign(
    payload,
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1h' }
  );
  
  const refreshToken = jwt.sign(
    payload,
    process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
  );
  
  return { accessToken, refreshToken };
}

/**
 * POST /api/auth/register
 * Register new user with optional workspace creation
 */
router.post('/register', [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email'),
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long'),
  body('name')
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage('Name is required and must be less than 255 characters'),
  body('workspaceName')
    .optional()
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage('Workspace name must be less than 255 characters')
], async (req, res) => {
  try {
    // Validate input
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { email, password, name, workspaceName } = req.body;

    // Check if user already exists
    const existingUser = await query(
      'SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL',
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        success: false,
        error: 'User already exists with this email address'
      });
    }

    // Hash password
    const saltRounds = 12;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Use transaction for user and workspace creation
    const result = await transaction(async (client) => {
      // Create user
      const userResult = await client.query(
        `INSERT INTO users (email, password, name, is_active) 
         VALUES ($1, $2, $3, $4) 
         RETURNING id, email, name, created_at`,
        [email, hashedPassword, name, true]
      );

      const user = userResult.rows[0];
      let tenantId = null;
      let tenantRole = null;

      // Create workspace if provided
      if (workspaceName && workspaceName.trim()) {
        const tenantSlug = workspaceName
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '');

        const tenantResult = await client.query(
          `INSERT INTO tenants (name, slug, settings)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [
            workspaceName.trim(),
            tenantSlug,
            JSON.stringify({
              allow_guest_access: false,
              default_board_permission: 'members'
            })
          ]
        );

        tenantId = tenantResult.rows[0].id;
        tenantRole = 'owner';

        // Add user as workspace owner
        await client.query(
          `INSERT INTO tenant_memberships (tenant_id, user_id, role, joined_at)
           VALUES ($1, $2, $3, NOW())`,
          [tenantId, user.id, tenantRole]
        );

        // Create a welcome board
        const boardResult = await client.query(
          `INSERT INTO boards (tenant_id, name, description, color, owner_id, settings)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [
            tenantId,
            'Welcome Board',
            'Get started with your first project board',
            '#0073ea',
            user.id,
            JSON.stringify({
              show_group_summary: true,
              allow_comments: true,
              allow_files: true,
              enable_automations: true
            })
          ]
        );

        const boardId = boardResult.rows[0].id;

        // Create default group
        const groupResult = await client.query(
          `INSERT INTO groups (tenant_id, board_id, name, color, position)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [tenantId, boardId, 'Getting Started', '#579bfc', 0]
        );

        const groupId = groupResult.rows[0].id;

        // Create default columns
        const columns = [
          { name: 'Task', type: 'text', position: 0, width: 200 },
          { name: 'Status', type: 'status', position: 1, width: 120, settings: {
            options: [
              { id: 'not_started', label: 'Not Started', color: '#c4c4c4' },
              { id: 'working_on_it', label: 'Working on it', color: '#fdcb6e' },
              { id: 'done', label: 'Done', color: '#00b894' }
            ]
          }},
          { name: 'Person', type: 'person', position: 2, width: 150 },
          { name: 'Due Date', type: 'date', position: 3, width: 130 }
        ];

        for (const column of columns) {
          await client.query(
            `INSERT INTO columns (tenant_id, board_id, name, type, position, width, settings)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [tenantId, boardId, column.name, column.type, column.position, column.width, JSON.stringify(column.settings || {})]
          );
        }

        // Create welcome item
        await client.query(
          `INSERT INTO items (tenant_id, board_id, group_id, name, position, values, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            tenantId, boardId, groupId,
            'Welcome to your CRM Platform!',
            0,
            JSON.stringify({ status: 'not_started' }),
            user.id
          ]
        );
      }

      // Log registration activity
      await client.query(
        `INSERT INTO activity_logs (user_id, tenant_id, action, details, ip_address)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          user.id,
          tenantId,
          'user_registered',
          JSON.stringify({ email, workspaceName: workspaceName || null }),
          req.ip
        ]
      );

      return { user, tenantId, tenantRole };
    });

    // Generate tokens
    const tokens = generateTokens(result.user.id, result.user.email, result.tenantId, result.tenantRole);

    // Log successful registration
    logger.info('User registered successfully', {
      userId: result.user.id,
      email: result.user.email,
      tenantId: result.tenantId,
      ip: req.ip
    });

    res.status(201).json({
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          name: result.user.name,
          createdAt: result.user.created_at
        },
        tenant: result.tenantId ? {
          id: result.tenantId,
          role: result.tenantRole
        } : null,
        ...tokens
      },
      message: 'Account created successfully'
    });

  } catch (error) {
    logger.error('Registration error:', { error: error.message, email: req.body.email });
    res.status(500).json({
      success: false,
      error: 'Registration failed. Please try again.'
    });
  }
});

/**
 * POST /api/auth/login
 * Login user with email and password
 */
router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: 'Please provide valid email and password'
      });
    }

    const { email, password } = req.body;

    // Get user with workspace info
    const userResult = await query(`
      SELECT u.id, u.email, u.name, u.password, u.is_active, u.avatar,
             tm.tenant_id, tm.role, t.name as tenant_name, t.slug as tenant_slug
      FROM users u
      LEFT JOIN tenant_memberships tm ON u.id = tm.user_id
      LEFT JOIN tenants t ON tm.tenant_id = t.id AND t.deleted_at IS NULL
      WHERE u.email = $1 AND u.deleted_at IS NULL
      ORDER BY tm.created_at ASC
      LIMIT 1
    `, [email]);

    if (userResult.rows.length === 0) {
      return res.status(401).json({
        success: false,
        error: 'Invalid email or password'
      });
    }

    const user = userResult.rows[0];

    if (!user.is_active) {
      return res.status(401).json({
        success: false,
        error: 'Account has been deactivated'
      });
    }

    // Verify password
    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      logger.warn('Failed login attempt', { email, ip: req.ip });
      return res.status(401).json({
        success: false,
        error: 'Invalid email or password'
      });
    }

    // Update last login
    await query(
      'UPDATE users SET last_login_at = NOW() WHERE id = $1',
      [user.id]
    );

    // Generate tokens
    const tokens = generateTokens(user.id, user.email, user.tenant_id, user.role);

    // Log activity
    await query(
      `INSERT INTO activity_logs (user_id, tenant_id, action, details, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        user.id,
        user.tenant_id,
        'user_login',
        JSON.stringify({ email, userAgent: req.get('User-Agent') }),
        req.ip
      ]
    );

    // Log successful login
    logger.info('User logged in successfully', {
      userId: user.id,
      email: user.email,
      tenantId: user.tenant_id,
      ip: req.ip
    });

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          avatar: user.avatar
        },
        tenant: user.tenant_id ? {
          id: user.tenant_id,
          name: user.tenant_name,
          slug: user.tenant_slug,
          role: user.role
        } : null,
        ...tokens
      }
    });

  } catch (error) {
    logger.error('Login error:', { error: error.message, email: req.body.email });
    res.status(500).json({
      success: false,
      error: 'Login failed. Please try again.'
    });
  }
});

/**
 * POST /api/auth/refresh
 * Refresh access token using refresh token
 */
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        error: 'Refresh token is required'
      });
    }

    // Verify refresh token
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET);
    
    // Generate new tokens
    const tokens = generateTokens(decoded.userId, decoded.email, decoded.tenantId, decoded.role);

    res.json({
      success: true,
      data: tokens
    });

  } catch (error) {
    logger.warn('Refresh token error:', { error: error.message });
    res.status(401).json({
      success: false,
      error: 'Invalid or expired refresh token'
    });
  }
});

/**
 * GET /api/auth/me
 * Get current user profile
 */
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const userResult = await query(`
      SELECT u.id, u.email, u.name, u.avatar, u.created_at, u.last_login_at,
             tm.tenant_id, tm.role, t.name as tenant_name, t.slug as tenant_slug
      FROM users u
      LEFT JOIN tenant_memberships tm ON u.id = tm.user_id
      LEFT JOIN tenants t ON tm.tenant_id = t.id AND t.deleted_at IS NULL
      WHERE u.id = $1 AND u.deleted_at IS NULL
    `, [req.user.userId]);

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    const user = userResult.rows[0];

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          avatar: user.avatar,
          createdAt: user.created_at,
          lastLoginAt: user.last_login_at
        },
        tenant: user.tenant_id ? {
          id: user.tenant_id,
          name: user.tenant_name,
          slug: user.tenant_slug,
          role: user.role
        } : null
      }
    });

  } catch (error) {
    logger.error('Get user profile error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get user profile'
    });
  }
});

/**
 * POST /api/auth/logout
 * Logout user (client should delete tokens)
 */
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    // Log activity
    await query(
      `INSERT INTO activity_logs (user_id, tenant_id, action, details, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        req.user.userId,
        req.user.tenantId,
        'user_logout',
        JSON.stringify({}),
        req.ip
      ]
    );

    logger.info('User logged out', {
      userId: req.user.userId,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Logged out successfully'
    });

  } catch (error) {
    logger.error('Logout error:', error);
    res.status(500).json({
      success: false,
      error: 'Logout failed'
    });
  }
});

export default router;