// apps/api/src/routes/items.js
// Item CRUD operations with real-time updates and comments

import express from 'express';
import { body, param, query as queryValidator, validationResult } from 'express-validator';
import { query, transaction } from '../database/connection.js';
import { requireBoardAccess, requireTenantIsolation } from '../middleware/auth.js';
import { logger } from '../utils/logger.js';
import { asyncHandler } from '../middleware/errorHandler.js';

const router = express.Router();

// Apply tenant isolation to all routes
router.use(requireTenantIsolation);

/**
 * GET /api/items
 * Get items with filtering and pagination
 */
router.get('/', [
  queryValidator('boardId').optional().isUUID().withMessage('Invalid board ID'),
  queryValidator('groupId').optional().isUUID().withMessage('Invalid group ID'),
  queryValidator('search').optional().trim(),
  queryValidator('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  queryValidator('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { 
    boardId, 
    groupId, 
    search, 
    page = 1, 
    limit = 50,
    sortBy = 'position',
    sortOrder = 'asc'
  } = req.query;

  const offset = (page - 1) * limit;

  let whereClause = 'WHERE i.tenant_id = $1 AND i.deleted_at IS NULL';
  let params = [req.user.tenantId];
  let paramIndex = 2;

  // Add board filter
  if (boardId) {
    whereClause += ` AND i.board_id = $${paramIndex}`;
    params.push(boardId);
    paramIndex++;
  }

  // Add group filter
  if (groupId) {
    whereClause += ` AND i.group_id = $${paramIndex}`;
    params.push(groupId);
    paramIndex++;
  }

  // Add search filter
  if (search) {
    whereClause += ` AND (i.name ILIKE $${paramIndex} OR i.values::text ILIKE $${paramIndex})`;
    params.push(`%${search}%`);
    paramIndex++;
  }

  // Validate sort fields
  const allowedSortFields = ['name', 'position', 'created_at', 'updated_at'];
  const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'position';
  const sortDirection = sortOrder === 'desc' ? 'DESC' : 'ASC';

  const itemsQuery = `
    SELECT i.id, i.name, i.group_id, i.position, i.values, i.parent_id,
           i.created_at, i.updated_at,
           b.name as board_name, b.id as board_id,
           g.name as group_name, g.color as group_color,
           u.name as created_by_name, u.avatar as created_by_avatar,
           COUNT(DISTINCT c.id) as comment_count,
           COUNT(DISTINCT f.id) as file_count,
           COUNT(DISTINCT sub.id) as subitem_count
    FROM items i
    LEFT JOIN boards b ON i.board_id = b.id
    LEFT JOIN groups g ON i.group_id = g.id
    LEFT JOIN users u ON i.created_by = u.id
    LEFT JOIN comments c ON i.id = c.item_id AND c.deleted_at IS NULL
    LEFT JOIN file_attachments f ON i.id = f.item_id AND f.deleted_at IS NULL
    LEFT JOIN items sub ON i.id = sub.parent_id AND sub.deleted_at IS NULL
    ${whereClause}
    GROUP BY i.id, b.name, b.id, g.name, g.color, u.name, u.avatar
    ORDER BY i.${sortField} ${sortDirection}
    LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
  `;

  const countQuery = `
    SELECT COUNT(DISTINCT i.id) as total
    FROM items i
    LEFT JOIN boards b ON i.board_id = b.id
    LEFT JOIN groups g ON i.group_id = g.id
    ${whereClause}
  `;

  const [itemsResult, countResult] = await Promise.all([
    query(itemsQuery, [...params, parseInt(limit), offset]),
    query(countQuery, params.slice(0, -2)) // Remove limit and offset
  ]);

  const total = parseInt(countResult.rows[0].total);
  const totalPages = Math.ceil(total / limit);

  res.json({
    success: true,
    data: {
      items: itemsResult.rows.map(item => ({
        ...item,
        comment_count: parseInt(item.comment_count),
        file_count: parseInt(item.file_count),
        subitem_count: parseInt(item.subitem_count)
      })),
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
 * GET /api/items/:itemId
 * Get single item with full details
 */
router.get('/:itemId', [
  param('itemId').isUUID().withMessage('Invalid item ID')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { itemId } = req.params;

  // Get item details
  const itemQuery = `
    SELECT i.id, i.name, i.group_id, i.position, i.values, i.parent_id,
           i.created_at, i.updated_at,
           b.id as board_id, b.name as board_name, b.permission,
           g.name as group_name, g.color as group_color,
           u.name as created_by_name, u.avatar as created_by_avatar,
           parent.name as parent_name
    FROM items i
    LEFT JOIN boards b ON i.board_id = b.id
    LEFT JOIN groups g ON i.group_id = g.id
    LEFT JOIN users u ON i.created_by = u.id
    LEFT JOIN items parent ON i.parent_id = parent.id
    WHERE i.id = $1 AND i.tenant_id = $2 AND i.deleted_at IS NULL
  `;

  // Get comments
  const commentsQuery = `
    SELECT c.id, c.content, c.mentions, c.created_at, c.updated_at,
           u.name as user_name, u.avatar as user_avatar, u.email as user_email
    FROM comments c
    LEFT JOIN users u ON c.user_id = u.id
    WHERE c.item_id = $1 AND c.deleted_at IS NULL
    ORDER BY c.created_at ASC
  `;

  // Get file attachments
  const filesQuery = `
    SELECT id, filename, original_name, mime_type, size, url, thumbnail_url,
           is_public, created_at
    FROM file_attachments
    WHERE item_id = $1 AND deleted_at IS NULL
    ORDER BY created_at DESC
  `;

  // Get subitems
  const subitemsQuery = `
    SELECT i.id, i.name, i.position, i.values, i.created_at,
           u.name as created_by_name
    FROM items i
    LEFT JOIN users u ON i.created_by = u.id
    WHERE i.parent_id = $1 AND i.deleted_at IS NULL
    ORDER BY i.position ASC
  `;

  // Get activity logs
  const activityQuery = `
    SELECT al.action, al.details, al.created_at,
           u.name as user_name, u.avatar as user_avatar
    FROM activity_logs al
    LEFT JOIN users u ON al.user_id = u.id
    WHERE al.item_id = $1
    ORDER BY al.created_at DESC
    LIMIT 20
  `;

  const [itemResult, commentsResult, filesResult, subitemsResult, activityResult] = await Promise.all([
    query(itemQuery, [itemId, req.user.tenantId]),
    query(commentsQuery, [itemId]),
    query(filesQuery, [itemId]),
    query(subitemsQuery, [itemId]),
    query(activityQuery, [itemId])
  ]);

  if (itemResult.rows.length === 0) {
    return res.status(404).json({
      success: false,
      error: 'Item not found'
    });
  }

  const item = itemResult.rows[0];

  // Check board access
  const boardAccess = await checkBoardAccess(req.user.userId, item.board_id, 'read');
  if (!boardAccess.hasAccess) {
    return res.status(403).json({
      success: false,
      error: 'Board access denied'
    });
  }

  res.json({
    success: true,
    data: {
      ...item,
      comments: commentsResult.rows,
      files: filesResult.rows,
      subitems: subitemsResult.rows,
      activity: activityResult.rows
    }
  });
}));

/**
 * POST /api/items
 * Create new item
 */
router.post('/', [
  body('boardId').isUUID().withMessage('Valid board ID is required'),
  body('groupId').isUUID().withMessage('Valid group ID is required'),
  body('name')
    .trim()
    .isLength({ min: 1, max: 500 })
    .withMessage('Item name is required and must be less than 500 characters'),
  body('values').optional().isObject().withMessage('Values must be an object'),
  body('parentId').optional().isUUID().withMessage('Parent ID must be valid UUID'),
  body('position').optional().isInt({ min: 0 }).withMessage('Position must be a non-negative integer')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { boardId, groupId, name, values = {}, parentId = null, position } = req.body;

  // Check board access
  const boardAccess = await checkBoardAccess(req.user.userId, boardId, 'write');
  if (!boardAccess.hasAccess) {
    return res.status(403).json({
      success: false,
      error: 'Board access denied'
    });
  }

  // Verify group belongs to board
  const groupCheck = await query(
    'SELECT id FROM groups WHERE id = $1 AND board_id = $2 AND tenant_id = $3 AND deleted_at IS NULL',
    [groupId, boardId, req.user.tenantId]
  );

  if (groupCheck.rows.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Group not found or does not belong to the specified board'
    });
  }

  const result = await transaction(async (client) => {
    // Get next position if not provided
    let itemPosition = position;
    if (itemPosition === undefined) {
      const positionResult = await client.query(
        'SELECT COALESCE(MAX(position), -1) + 1 as next_position FROM items WHERE group_id = $1 AND deleted_at IS NULL',
        [groupId]
      );
      itemPosition = positionResult.rows[0].next_position;
    }

    // Validate parent item if provided
    if (parentId) {
      const parentCheck = await client.query(
        'SELECT id FROM items WHERE id = $1 AND board_id = $2 AND tenant_id = $3 AND deleted_at IS NULL',
        [parentId, boardId, req.user.tenantId]
      );
      
      if (parentCheck.rows.length === 0) {
        throw new Error('Parent item not found');
      }
    }

    // Create item
    const itemResult = await client.query(`
      INSERT INTO items (tenant_id, board_id, group_id, name, position, values, parent_id, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id, name, position, values, parent_id, created_at, updated_at
    `, [
      req.user.tenantId,
      boardId,
      groupId,
      name,
      itemPosition,
      JSON.stringify(values),
      parentId,
      req.user.userId
    ]);

    const item = itemResult.rows[0];

    // Log activity
    await client.query(`
      INSERT INTO activity_logs (tenant_id, user_id, board_id, item_id, action, details)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      req.user.tenantId,
      req.user.userId,
      boardId,
      item.id,
      parentId ? 'subitem_created' : 'item_created',
      JSON.stringify({ 
        item_name: name, 
        group_id: groupId,
        parent_id: parentId,
        values: Object.keys(values)
      })
    ]);

    return item;
  });

  logger.info('Item created', {
    itemId: result.id,
    itemName: name,
    boardId,
    groupId,
    userId: req.user.userId
  });

  res.status(201).json({
    success: true,
    data: {
      ...result,
      board_id: boardId,
      group_id: groupId,
      created_by_name: req.user.name
    },
    message: 'Item created successfully'
  });
}));

/**
 * PUT /api/items/:itemId
 * Update item
 */
router.put('/:itemId', [
  param('itemId').isUUID().withMessage('Invalid item ID'),
  body('name').optional().trim().isLength({ min: 1, max: 500 }).withMessage('Name must be less than 500 characters'),
  body('values').optional().isObject().withMessage('Values must be an object'),
  body('groupId').optional().isUUID().withMessage('Group ID must be valid UUID'),
  body('position').optional().isInt({ min: 0 }).withMessage('Position must be non-negative')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { itemId } = req.params;
  const updates = req.body;

  // Get current item to check board access
  const currentItem = await query(`
    SELECT board_id, name, values, group_id, position
    FROM items
    WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
  `, [itemId, req.user.tenantId]);

  if (currentItem.rows.length === 0) {
    return res.status(404).json({
      success: false,
      error: 'Item not found'
    });
  }

  const item = currentItem.rows[0];
  
  // Check board access
  const boardAccess = await checkBoardAccess(req.user.userId, item.board_id, 'write');
  if (!boardAccess.hasAccess) {
    return res.status(403).json({
      success: false,
      error: 'Board access denied'
    });
  }

  const result = await transaction(async (client) => {
    // Track changes for activity log
    const changes = {};
    
    // Build dynamic update query
    const allowedFields = ['name', 'values', 'group_id', 'position'];
    const updateFields = Object.keys(updates).filter(key => allowedFields.includes(key));

    if (updateFields.length === 0) {
      return item;
    }

    // Validate group change if provided
    if (updates.groupId) {
      const groupCheck = await client.query(
        'SELECT id FROM groups WHERE id = $1 AND board_id = $2 AND tenant_id = $3 AND deleted_at IS NULL',
        [updates.groupId, item.board_id, req.user.tenantId]
      );
      
      if (groupCheck.rows.length === 0) {
        throw new Error('Target group not found');
      }
    }

    const setClause = updateFields.map((field, index) => {
      const paramIndex = index + 3;
      if (field === 'values') {
        changes.values = { old: item.values, new: updates.values };
        return `values = ${paramIndex}`;
      }
      if (field === 'group_id') {
        changes.group_moved = { old: item.group_id, new: updates.groupId };
        return `group_id = ${paramIndex}`;
      }
      if (field === 'name') {
        changes.name = { old: item.name, new: updates.name };
      }
      if (field === 'position') {
        changes.position = { old: item.position, new: updates.position };
      }
      return `${field} = ${paramIndex}`;
    });

    const values = updateFields.map(field => {
      if (field === 'values') {
        return JSON.stringify(updates[field]);
      }
      if (field === 'group_id') {
        return updates.groupId;
      }
      return updates[field];
    });

    // Update item
    const updateResult = await client.query(`
      UPDATE items
      SET ${setClause.join(', ')}, updated_at = NOW()
      WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
      RETURNING id, name, values, group_id, position, updated_at
    `, [itemId, req.user.tenantId, ...values]);

    const updatedItem = updateResult.rows[0];

    // Log activity
    await client.query(`
      INSERT INTO activity_logs (tenant_id, user_id, board_id, item_id, action, details)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      req.user.tenantId,
      req.user.userId,
      item.board_id,
      itemId,
      'item_updated',
      JSON.stringify({ 
        item_name: updatedItem.name,
        changes,
        updated_fields: updateFields
      })
    ]);

    return updatedItem;
  });

  logger.info('Item updated', {
    itemId,
    updates: Object.keys(updates),
    userId: req.user.userId
  });

  res.json({
    success: true,
    data: result,
    message: 'Item updated successfully'
  });
}));

/**
 * DELETE /api/items/:itemId
 * Soft delete item
 */
router.delete('/:itemId', [
  param('itemId').isUUID().withMessage('Invalid item ID')
], asyncHandler(async (req, res) => {
  const { itemId } = req.params;

  // Get item details for board access check
  const itemCheck = await query(`
    SELECT board_id, name, parent_id
    FROM items
    WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
  `, [itemId, req.user.tenantId]);

  if (itemCheck.rows.length === 0) {
    return res.status(404).json({
      success: false,
      error: 'Item not found'
    });
  }

  const item = itemCheck.rows[0];

  // Check board access
  const boardAccess = await checkBoardAccess(req.user.userId, item.board_id, 'write');
  if (!boardAccess.hasAccess) {
    return res.status(403).json({
      success: false,
      error: 'Board access denied'
    });
  }

  await transaction(async (client) => {
    // Soft delete item
    await client.query(`
      UPDATE items
      SET deleted_at = NOW()
      WHERE id = $1 AND tenant_id = $2
    `, [itemId, req.user.tenantId]);

    // Also soft delete all subitems
    await client.query(`
      UPDATE items
      SET deleted_at = NOW()
      WHERE parent_id = $1 AND tenant_id = $2
    `, [itemId, req.user.tenantId]);

    // Soft delete comments
    await client.query(`
      UPDATE comments
      SET deleted_at = NOW()
      WHERE item_id = $1 AND tenant_id = $2
    `, [itemId, req.user.tenantId]);

    // Soft delete file attachments
    await client.query(`
      UPDATE file_attachments
      SET deleted_at = NOW()
      WHERE item_id = $1 AND tenant_id = $2
    `, [itemId, req.user.tenantId]);

    // Log activity
    await client.query(`
      INSERT INTO activity_logs (tenant_id, user_id, board_id, item_id, action, details)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      req.user.tenantId,
      req.user.userId,
      item.board_id,
      itemId,
      'item_deleted',
      JSON.stringify({ 
        item_name: item.name,
        was_subitem: !!item.parent_id
      })
    ]);
  });

  logger.info('Item deleted', {
    itemId,
    itemName: item.name,
    userId: req.user.userId
  });

  res.json({
    success: true,
    message: 'Item deleted successfully'
  });
}));

/**
 * POST /api/items/:itemId/comments
 * Add comment to item
 */
router.post('/:itemId/comments', [
  param('itemId').isUUID().withMessage('Invalid item ID'),
  body('content')
    .trim()
    .isLength({ min: 1, max: 2000 })
    .withMessage('Comment content is required and must be less than 2000 characters'),
  body('mentions').optional().isArray().withMessage('Mentions must be an array of user IDs')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { itemId } = req.params;
  const { content, mentions = [] } = req.body;

  // Get item and check board access
  const itemCheck = await query(`
    SELECT board_id, name
    FROM items
    WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
  `, [itemId, req.user.tenantId]);

  if (itemCheck.rows.length === 0) {
    return res.status(404).json({
      success: false,
      error: 'Item not found'
    });
  }

  const item = itemCheck.rows[0];

  // Check board access
  const boardAccess = await checkBoardAccess(req.user.userId, item.board_id, 'read');
  if (!boardAccess.hasAccess) {
    return res.status(403).json({
      success: false,
      error: 'Board access denied'
    });
  }

  const result = await transaction(async (client) => {
    // Create comment
    const commentResult = await client.query(`
      INSERT INTO comments (tenant_id, item_id, user_id, content, mentions)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, content, mentions, created_at
    `, [
      req.user.tenantId,
      itemId,
      req.user.userId,
      content,
      mentions.length > 0 ? mentions : null
    ]);

    const comment = commentResult.rows[0];

    // Log activity
    await client.query(`
      INSERT INTO activity_logs (tenant_id, user_id, board_id, item_id, action, details)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      req.user.tenantId,
      req.user.userId,
      item.board_id,
      itemId,
      'comment_added',
      JSON.stringify({ 
        item_name: item.name,
        comment_preview: content.substring(0, 100),
        mentions_count: mentions.length
      })
    ]);

    // Create notifications for mentioned users
    if (mentions.length > 0) {
      for (const mentionedUserId of mentions) {
        await client.query(`
          INSERT INTO notifications (tenant_id, user_id, type, title, body, board_id, item_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [
          req.user.tenantId,
          mentionedUserId,
          'mention',
          'You were mentioned in a comment',
          `${req.user.name} mentioned you in "${item.name}": ${content.substring(0, 100)}`,
          item.board_id,
          itemId
        ]);
      }
    }

    return comment;
  });

  res.status(201).json({
    success: true,
    data: {
      ...result,
      user_name: req.user.name,
      user_avatar: null // TODO: Add user avatar
    },
    message: 'Comment added successfully'
  });
}));

/**
 * POST /api/items/bulk-update
 * Bulk update multiple items
 */
router.post('/bulk-update', [
  body('itemIds')
    .isArray({ min: 1 })
    .withMessage('Item IDs array is required'),
  body('itemIds.*')
    .isUUID()
    .withMessage('All item IDs must be valid UUIDs'),
  body('updates')
    .isObject()
    .withMessage('Updates object is required')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array()
    });
  }

  const { itemIds, updates } = req.body;

  if (itemIds.length > 100) {
    return res.status(400).json({
      success: false,
      error: 'Cannot update more than 100 items at once'
    });
  }

  // Get all items and check board access
  const itemsCheck = await query(`
    SELECT id, board_id, name
    FROM items
    WHERE id = ANY($1) AND tenant_id = $2 AND deleted_at IS NULL
  `, [itemIds, req.user.tenantId]);

  if (itemsCheck.rows.length !== itemIds.length) {
    return res.status(400).json({
      success: false,
      error: 'Some items were not found'
    });
  }

  // Check board access for all items
  const boardIds = [...new Set(itemsCheck.rows.map(item => item.board_id))];
  for (const boardId of boardIds) {
    const access = await checkBoardAccess(req.user.userId, boardId, 'write');
    if (!access.hasAccess) {
      return res.status(403).json({
        success: false,
        error: `Access denied for board ${boardId}`
      });
    }
  }

  const results = await transaction(async (client) => {
    const updatedItems = [];
    const errors = [];

    for (const itemId of itemIds) {
      try {
        // Build update query
        const allowedFields = ['values', 'group_id', 'position'];
        const updateFields = Object.keys(updates).filter(key => allowedFields.includes(key));

        if (updateFields.length === 0) {
          continue;
        }

        const setClause = updateFields.map((field, index) => {
          if (field === 'values') return `values = values || ${index + 3}::jsonb`;
          if (field === 'group_id') return `group_id = ${index + 3}`;
          return `${field} = ${index + 3}`;
        }).join(', ');

        const values = updateFields.map(field => {
          if (field === 'values') return JSON.stringify(updates[field]);
          if (field === 'group_id') return updates.groupId;
          return updates[field];
        });

        const result = await client.query(`
          UPDATE items
          SET ${setClause}, updated_at = NOW()
          WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
          RETURNING id, name
        `, [itemId, req.user.tenantId, ...values]);

        if (result.rows.length > 0) {
          updatedItems.push(result.rows[0]);
        }

      } catch (error) {
        errors.push({ itemId, error: error.message });
      }
    }

    // Log bulk update activity
    if (updatedItems.length > 0) {
      await client.query(`
        INSERT INTO activity_logs (tenant_id, user_id, action, details)
        VALUES ($1, $2, $3, $4)
      `, [
        req.user.tenantId,
        req.user.userId,
        'bulk_update',
        JSON.stringify({ 
          updated_count: updatedItems.length,
          error_count: errors.length,
          updates: Object.keys(updates)
        })
      ]);
    }

    return { updatedItems, errors };
  });

  logger.info('Bulk update completed', {
    totalItems: itemIds.length,
    updatedCount: results.updatedItems.length,
    errorCount: results.errors.length,
    userId: req.user.userId
  });

  res.json({
    success: true,
    data: {
      updated: results.updatedItems.length,
      errors: results.errors.length,
      items: results.updatedItems,
      ...(results.errors.length > 0 && { errors: results.errors })
    },
    message: `Successfully updated ${results.updatedItems.length} items`
  });
}));

// Import the checkBoardAccess function
import { checkBoardAccess } from '../middleware/auth.js';

export default router;