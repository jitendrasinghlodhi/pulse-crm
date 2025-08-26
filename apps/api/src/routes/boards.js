// apps/api/src/routes/boards.js
// Board CRUD operations with real-time updates

import express from 'express';
import { body, param, query as queryValidator, validationResult } from 'express-validator';
import { query, transaction } from '../database/connection.js';
import { requireRole, requireBoardAccess, requireTenantIsolation } from '../middleware/auth.js';
import { logger } from '../utils/logger.js';
import { asyncHandler } from '../middleware/errorHandler.js';

const router = express.Router();

// Apply tenant isolation to all routes
router.use(requireTenantIsolation);

/**
 * GET /api/boards
 * Get all boards for current user's tenant
 */
router.get('/', asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, search, sortBy = 'name', sortOrder = 'asc' } = req.query;
  const offset = (page - 1) * limit;

  let whereClause = 'WHERE b.tenant_id = $1 AND b.deleted_at IS NULL';
  let params = [req.user.tenantId];
  let paramIndex = 2;

  // Add search filter
  if (search) {
    whereClause += ` AND (b.name ILIKE $${paramIndex} OR b.description ILIKE $${paramIndex})`;
    params.push(`%${search}%`);
    paramIndex++;
  }

  // Validate sort fields
  const allowedSortFields = ['name', 'created_at', 'updated_at', 'position'];
  const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'name';
  const sortDirection = sortOrder === 'desc' ? 'DESC' : 'ASC';

  const boardsQuery = `
    SELECT b.id, b.name, b.description, b.color, b.icon, b.permission, 
           b.position, b.settings, b.created_at, b.updated_at,
           u.name as owner_name, u.email as owner_email,
           COUNT(DISTINCT g.id) as group_count,
           COUNT(DISTINCT i.id) as item_count,
           COUNT(DISTINCT c.id) as column_count
    FROM boards b
    LEFT JOIN users u ON b.owner_id = u.id
    LEFT JOIN groups g ON b.id = g.board_id AND g.deleted_at IS NULL
    LEFT JOIN items i ON b.id = i.board_id AND i.deleted_at IS NULL
    LEFT JOIN columns c ON b.id = c.board_id AND c.deleted_at IS NULL
    ${whereClause}
    GROUP BY b.id, u.name, u.email
    ORDER BY b.${sortField} ${sortDirection}
    LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
  `;

  const countQuery = `
    SELECT COUNT(DISTINCT b.id) as total
    FROM boards b
    ${whereClause}
  `;

  const [boardsResult, countResult] = await Promise.all([
    query(boardsQuery, [...params, parseInt(limit), offset]),
    query(countQuery, params.slice(0, -2)) // Remove limit and offset params
  ]);

  const total = parseInt(countResult.rows[0].total);
  const totalPages = Math.ceil(total / limit);

  res.json({
    success: true,
    data: {
      boards: boardsResult.rows,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1
      }
    }
  });
}));

/**
 * GET /api/boards/:boardId
 * Get single board with full details
 */
router.get('/:boardId', [
  param('boardId').isUUID().withMessage('Invalid board ID')
], requireBoardAccess('read'), asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { boardId } = req.params;

  // Get board with all related data
  const boardQuery = `
    SELECT b.id, b.name, b.description, b.color, b.icon, b.permission, 
           b.position, b.settings, b.created_at, b.updated_at,
           u.name as owner_name, u.email as owner_email, u.avatar as owner_avatar
    FROM boards b
    LEFT JOIN users u ON b.owner_id = u.id
    WHERE b.id = $1 AND b.tenant_id = $2 AND b.deleted_at IS NULL
  `;

  // Get groups
  const groupsQuery = `
    SELECT id, name, color, collapsed, position
    FROM groups
    WHERE board_id = $1 AND deleted_at IS NULL
    ORDER BY position ASC
  `;

  // Get columns
  const columnsQuery = `
    SELECT id, name, type, settings, position, width, required
    FROM columns
    WHERE board_id = $1 AND deleted_at IS NULL
    ORDER BY position ASC
  `;

  // Get items with values
  const itemsQuery = `
    SELECT i.id, i.name, i.group_id, i.position, i.values, i.parent_id,
           i.created_at, i.updated_at,
           u.name as created_by_name, u.avatar as created_by_avatar,
           COUNT(c.id) as comment_count,
           COUNT(f.id) as file_count
    FROM items i
    LEFT JOIN users u ON i.created_by = u.id
    LEFT JOIN comments c ON i.id = c.item_id AND c.deleted_at IS NULL
    LEFT JOIN file_attachments f ON i.id = f.item_id AND f.deleted_at IS NULL
    WHERE i.board_id = $1 AND i.deleted_at IS NULL
    GROUP BY i.id, u.name, u.avatar
    ORDER BY i.group_id, i.position ASC
  `;

  // Get recent activity
  const activityQuery = `
    SELECT al.action, al.details, al.created_at,
           u.name as user_name, u.avatar as user_avatar,
           i.name as item_name
    FROM activity_logs al
    LEFT JOIN users u ON al.user_id = u.id
    LEFT JOIN items i ON al.item_id = i.id
    WHERE al.board_id = $1
    ORDER BY al.created_at DESC
    LIMIT 20
  `;

  const [boardResult, groupsResult, columnsResult, itemsResult, activityResult] = await Promise.all([
    query(boardQuery, [boardId, req.user.tenantId]),
    query(groupsQuery, [boardId]),
    query(columnsQuery, [boardId]),
    query(itemsQuery, [boardId]),
    query(activityQuery, [boardId])
  ]);

  if (boardResult.rows.length === 0) {
    return res.status(404).json({
      success: false,
      error: 'Board not found'
    });
  }

  const board = boardResult.rows[0];
  const groups = groupsResult.rows;
  const columns = columnsResult.rows;
  const items = itemsResult.rows;
  const activity = activityResult.rows;

  // Group items by group_id
  const groupedItems = items.reduce((acc, item) => {
    if (!acc[item.group_id]) {
      acc[item.group_id] = [];
    }
    acc[item.group_id].push(item);
    return acc;
  }, {});

  // Add items to groups
  const groupsWithItems = groups.map(group => ({
    ...group,
    items: groupedItems[group.id] || []
  }));

  res.json({
    success: true,
    data: {
      ...board,
      groups: groupsWithItems,
      columns,
      activity,
      stats: {
        totalItems: items.length,
        totalGroups: groups.length,
        totalColumns: columns.length
      }
    }
  });
}));

/**
 * POST /api/boards
 * Create new board
 */
router.post('/', [
  body('name')
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage('Board name is required and must be less than 255 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 1000 })
    .withMessage('Description must be less than 1000 characters'),
  body('color')
    .optional()
    .matches(/^#[0-9A-F]{6}$/i)
    .withMessage('Color must be a valid hex color'),
  body('permission')
    .optional()
    .isIn(['private', 'members', 'public'])
    .withMessage('Permission must be private, members, or public')
], requireRole(['owner', 'admin', 'member']), asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const {
    name,
    description = '',
    color = '#0073ea',
    icon = null,
    permission = 'members'
  } = req.body;

  const result = await transaction(async (client) => {
    // Get next position
    const positionResult = await client.query(
      'SELECT COALESCE(MAX(position), -1) + 1 as next_position FROM boards WHERE tenant_id = $1 AND deleted_at IS NULL',
      [req.user.tenantId]
    );
    const position = positionResult.rows[0].next_position;

    // Create board
    const boardResult = await client.query(`
      INSERT INTO boards (tenant_id, name, description, color, icon, permission, owner_id, position, settings)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id, name, description, color, icon, permission, position, settings, created_at
    `, [
      req.user.tenantId,
      name,
      description,
      color,
      icon,
      permission,
      req.user.userId,
      position,
      JSON.stringify({
        show_group_summary: true,
        allow_comments: true,
        allow_files: true,
        enable_automations: true,
        default_view: 'table'
      })
    ]);

    const board = boardResult.rows[0];

    // Create default group
    const groupResult = await client.query(`
      INSERT INTO groups (tenant_id, board_id, name, color, position)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, name, color, position
    `, [req.user.tenantId, board.id, 'New Group', '#579bfc', 0]);

    const group = groupResult.rows[0];

    // Create default columns
    const defaultColumns = [
      { name: 'Item', type: 'text', position: 0, width: 200, required: true },
      { 
        name: 'Status', 
        type: 'status', 
        position: 1, 
        width: 120,
        settings: {
          options: [
            { id: 'not_started', label: 'Not Started', color: '#c4c4c4' },
            { id: 'working_on_it', label: 'Working on it', color: '#fdcb6e' },
            { id: 'done', label: 'Done', color: '#00b894' }
          ]
        }
      },
      { name: 'Person', type: 'person', position: 2, width: 150 },
      { name: 'Due Date', type: 'date', position: 3, width: 130 }
    ];

    const columns = [];
    for (const column of defaultColumns) {
      const columnResult = await client.query(`
        INSERT INTO columns (tenant_id, board_id, name, type, settings, position, width, required)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id, name, type, settings, position, width, required
      `, [
        req.user.tenantId,
        board.id,
        column.name,
        column.type,
        JSON.stringify(column.settings || {}),
        column.position,
        column.width,
        column.required || false
      ]);
      columns.push(columnResult.rows[0]);
    }

    // Log activity
    await client.query(`
      INSERT INTO activity_logs (tenant_id, user_id, board_id, action, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      req.user.tenantId,
      req.user.userId,
      board.id,
      'board_created',
      JSON.stringify({ board_name: name, permission })
    ]);

    return { board, group, columns };
  });

  logger.info('Board created', {
    boardId: result.board.id,
    boardName: name,
    userId: req.user.userId,
    tenantId: req.user.tenantId
  });

  res.status(201).json({
    success: true,
    data: {
      ...result.board,
      groups: [result.group],
      columns: result.columns
    },
    message: 'Board created successfully'
  });
}));

/**
 * PUT /api/boards/:boardId
 * Update board
 */
router.put('/:boardId', [
  param('boardId').isUUID().withMessage('Invalid board ID'),
  body('name')
    .optional()
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage('Board name must be less than 255 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 1000 })
    .withMessage('Description must be less than 1000 characters'),
  body('color')
    .optional()
    .matches(/^#[0-9A-F]{6}$/i)
    .withMessage('Color must be a valid hex color'),
  body('permission')
    .optional()
    .isIn(['private', 'members', 'public'])
    .withMessage('Permission must be private, members, or public')
], requireBoardAccess('write'), asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { boardId } = req.params;
  const updates = req.body;

  // Build dynamic update query
  const allowedFields = ['name', 'description', 'color', 'icon', 'permission', 'settings'];
  const updateFields = Object.keys(updates).filter(key => allowedFields.includes(key));

  if (updateFields.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'No valid fields to update'
    });
  }

  const setClause = updateFields.map((field, index) => `${field} = $${index + 3}`).join(', ');
  const values = updateFields.map(field => {
    if (field === 'settings' && typeof updates[field] === 'object') {
      return JSON.stringify(updates[field]);
    }
    return updates[field];
  });

  const result = await query(`
    UPDATE boards
    SET ${setClause}, updated_at = NOW()
    WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
    RETURNING id, name, description, color, icon, permission, settings, updated_at
  `, [boardId, req.user.tenantId, ...values]);

  if (result.rows.length === 0) {
    return res.status(404).json({
      success: false,
      error: 'Board not found'
    });
  }

  // Log activity
  await query(`
    INSERT INTO activity_logs (tenant_id, user_id, board_id, action, details)
    VALUES ($1, $2, $3, $4, $5)
  `, [
    req.user.tenantId,
    req.user.userId,
    boardId,
    'board_updated',
    JSON.stringify({ updated_fields: updateFields, changes: updates })
  ]);

  logger.info('Board updated', {
    boardId,
    updates: updateFields,
    userId: req.user.userId
  });

  res.json({
    success: true,
    data: result.rows[0],
    message: 'Board updated successfully'
  });
}));

/**
 * DELETE /api/boards/:boardId
 * Soft delete board
 */
router.delete('/:boardId', [
  param('boardId').isUUID().withMessage('Invalid board ID')
], requireBoardAccess('write'), requireRole(['owner', 'admin']), asyncHandler(async (req, res) => {
  const { boardId } = req.params;

  const result = await transaction(async (client) => {
    // Soft delete board
    const boardResult = await client.query(`
      UPDATE boards
      SET deleted_at = NOW()
      WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
      RETURNING name
    `, [boardId, req.user.tenantId]);

    if (boardResult.rows.length === 0) {
      throw new Error('Board not found');
    }

    const boardName = boardResult.rows[0].name;

    // Soft delete all related data
    await Promise.all([
      client.query('UPDATE groups SET deleted_at = NOW() WHERE board_id = $1', [boardId]),
      client.query('UPDATE columns SET deleted_at = NOW() WHERE board_id = $1', [boardId]),
      client.query('UPDATE items SET deleted_at = NOW() WHERE board_id = $1', [boardId]),
      client.query('UPDATE comments SET deleted_at = NOW() WHERE item_id IN (SELECT id FROM items WHERE board_id = $1)', [boardId]),
      client.query('UPDATE file_attachments SET deleted_at = NOW() WHERE board_id = $1', [boardId]),
      client.query('UPDATE automations SET deleted_at = NOW() WHERE board_id = $1', [boardId])
    ]);

    // Log activity
    await client.query(`
      INSERT INTO activity_logs (tenant_id, user_id, board_id, action, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      req.user.tenantId,
      req.user.userId,
      boardId,
      'board_deleted',
      JSON.stringify({ board_name: boardName })
    ]);

    return boardName;
  });

  logger.info('Board deleted', {
    boardId,
    boardName: result,
    userId: req.user.userId
  });

  res.json({
    success: true,
    message: 'Board deleted successfully'
  });
}));

export default router;