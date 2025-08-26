// apps/api/src/socket/socketHandlers.js
// Socket.IO event handlers for real-time collaboration

import jwt from 'jsonwebtoken';
import { query } from '../database/connection.js';
import { logger } from '../utils/logger.js';
import { checkBoardAccess } from '../middleware/auth.js';

// Store active connections
const activeConnections = new Map(); // userId -> Set of socket IDs
const boardRooms = new Map(); // boardId -> Set of user info
const typingUsers = new Map(); // boardId -> Map of userId -> typing data

/**
 * Setup Socket.IO server with authentication and event handlers
 */
export function setupSocketIO(io) {
  // Authentication middleware for Socket.IO
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');
      
      if (!token) {
        return next(new Error('Authentication token required'));
      }

      // Verify JWT token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      // Get user data
      const userResult = await query(`
        SELECT u.id, u.email, u.name, u.avatar, u.is_active,
               tm.tenant_id, tm.role, t.name as tenant_name
        FROM users u
        LEFT JOIN tenant_memberships tm ON u.id = tm.user_id
        LEFT JOIN tenants t ON tm.tenant_id = t.id AND t.deleted_at IS NULL
        WHERE u.id = $1 AND u.deleted_at IS NULL AND u.is_active = true
      `, [decoded.userId]);

      if (userResult.rows.length === 0) {
        return next(new Error('User not found or inactive'));
      }

      const user = userResult.rows[0];
      
      // Attach user data to socket
      socket.user = {
        userId: user.id,
        email: user.email,
        name: user.name,
        avatar: user.avatar,
        tenantId: user.tenant_id,
        role: user.role,
        tenantName: user.tenant_name
      };

      logger.info('Socket authenticated', {
        userId: user.id,
        socketId: socket.id
      });

      next();
    } catch (error) {
      logger.warn('Socket authentication failed', {
        error: error.message,
        socketId: socket.id
      });
      next(new Error('Authentication failed'));
    }
  });

  // Handle new connections
  io.on('connection', (socket) => {
    const { userId, name } = socket.user;
    
    logger.info('User connected', {
      userId,
      name,
      socketId: socket.id
    });

    // Track active connection
    if (!activeConnections.has(userId)) {
      activeConnections.set(userId, new Set());
    }
    activeConnections.get(userId).add(socket.id);

    // Send connection confirmation
    socket.emit('connected', {
      userId,
      name,
      timestamp: new Date().toISOString()
    });

    /**
     * JOIN BOARD ROOM
     * User joins a board for real-time collaboration
     */
    socket.on('join-board', async (data) => {
      try {
        const { boardId } = data;

        if (!boardId) {
          socket.emit('error', { message: 'Board ID is required' });
          return;
        }

        // Check board access
        const access = await checkBoardAccess(userId, boardId, 'read');
        if (!access.hasAccess) {
          socket.emit('error', { message: 'Board access denied' });
          return;
        }

        // Join the board room
        socket.join(`board:${boardId}`);
        socket.currentBoardId = boardId;

        // Track users in board room
        if (!boardRooms.has(boardId)) {
          boardRooms.set(boardId, new Map());
        }
        
        const boardUsers = boardRooms.get(boardId);
        boardUsers.set(userId, {
          userId,
          name,
          avatar: socket.user.avatar,
          joinedAt: new Date().toISOString(),
          socketId: socket.id
        });

        // Get current board users
        const currentUsers = Array.from(boardUsers.values())
          .filter(user => user.userId !== userId);

        // Notify user of current board members
        socket.emit('board-users', {
          boardId,
          users: currentUsers
        });

        // Notify others that user joined
        socket.to(`board:${boardId}`).emit('user-joined', {
          boardId,
          user: {
            userId,
            name,
            avatar: socket.user.avatar,
            joinedAt: new Date().toISOString()
          }
        });

        logger.info('User joined board', {
          userId,
          boardId,
          totalUsers: boardUsers.size
        });

      } catch (error) {
        logger.error('Join board error', {
          userId,
          error: error.message,
          data
        });
        socket.emit('error', { message: 'Failed to join board' });
      }
    });

    /**
     * LEAVE BOARD ROOM
     * User leaves a board
     */
    socket.on('leave-board', (data) => {
      try {
        const { boardId } = data;

        if (socket.currentBoardId === boardId) {
          handleBoardLeave(socket, boardId);
        }

      } catch (error) {
        logger.error('Leave board error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * ITEM UPDATES
     * Real-time item value changes
     */
    socket.on('item-update', async (data) => {
      try {
        const { boardId, itemId, columnId, newValue, oldValue } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          socket.emit('error', { message: 'Not connected to this board' });
          return;
        }

        // Check write access
        const access = await checkBoardAccess(userId, boardId, 'write');
        if (!access.hasAccess) {
          socket.emit('error', { message: 'Write access denied' });
          return;
        }

        // Update item in database
        const result = await query(`
          UPDATE items
          SET values = jsonb_set(values, $1, $2, true), updated_at = NOW()
          WHERE id = $3 AND tenant_id = $4 AND deleted_at IS NULL
          RETURNING values
        `, [
          `{${columnId}}`,
          JSON.stringify(newValue),
          itemId,
          socket.user.tenantId
        ]);

        if (result.rows.length === 0) {
          socket.emit('error', { message: 'Item not found' });
          return;
        }

        // Log activity
        await query(`
          INSERT INTO activity_logs (tenant_id, user_id, board_id, item_id, action, details)
          VALUES ($1, $2, $3, $4, $5, $6)
        `, [
          socket.user.tenantId,
          userId,
          boardId,
          itemId,
          'item_updated',
          JSON.stringify({
            column_id: columnId,
            old_value: oldValue,
            new_value: newValue,
            real_time: true
          })
        ]);

        // Broadcast to other users in the board
        socket.to(`board:${boardId}`).emit('item-updated', {
          boardId,
          itemId,
          columnId,
          newValue,
          oldValue,
          updatedBy: {
            userId,
            name
          },
          timestamp: new Date().toISOString()
        });

        // Confirm update to sender
        socket.emit('item-update-confirmed', {
          itemId,
          columnId,
          newValue,
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Item update error', {
          userId,
          error: error.message,
          data
        });
        socket.emit('error', { message: 'Failed to update item' });
      }
    });

    /**
     * TYPING INDICATORS
     * Show when users are typing in cells
     */
    socket.on('typing', (data) => {
      try {
        const { boardId, itemId, columnId, isTyping } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          return;
        }

        if (!typingUsers.has(boardId)) {
          typingUsers.set(boardId, new Map());
        }

        const boardTyping = typingUsers.get(boardId);
        const typingKey = `${itemId}-${columnId}`;

        if (isTyping) {
          boardTyping.set(typingKey, {
            userId,
            name,
            itemId,
            columnId,
            startedAt: Date.now()
          });

          // Clear typing indicator after 3 seconds
          setTimeout(() => {
            if (boardTyping.has(typingKey)) {
              boardTyping.delete(typingKey);
              socket.to(`board:${boardId}`).emit('user-stopped-typing', {
                boardId,
                itemId,
                columnId,
                userId
              });
            }
          }, 3000);

        } else {
          boardTyping.delete(typingKey);
        }

        // Broadcast typing status
        socket.to(`board:${boardId}`).emit('user-typing', {
          boardId,
          itemId,
          columnId,
          userId,
          name,
          isTyping
        });

      } catch (error) {
        logger.error('Typing indicator error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * CURSOR POSITION
     * Show user cursors for better collaboration awareness
     */
    socket.on('cursor-position', (data) => {
      try {
        const { boardId, itemId, columnId, position } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          return;
        }

        socket.to(`board:${boardId}`).emit('user-cursor', {
          boardId,
          itemId,
          columnId,
          position,
          user: {
            userId,
            name,
            avatar: socket.user.avatar
          },
          timestamp: Date.now()
        });

      } catch (error) {
        logger.error('Cursor position error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * ITEM DRAG & DROP
     * Real-time item position updates
     */
    socket.on('item-moved', async (data) => {
      try {
        const { boardId, itemId, newGroupId, newPosition, oldGroupId, oldPosition } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          socket.emit('error', { message: 'Not connected to this board' });
          return;
        }

        // Check write access
        const access = await checkBoardAccess(userId, boardId, 'write');
        if (!access.hasAccess) {
          socket.emit('error', { message: 'Write access denied' });
          return;
        }

        // Update item position in database
        const result = await query(`
          UPDATE items
          SET group_id = $1, position = $2, updated_at = NOW()
          WHERE id = $3 AND tenant_id = $4 AND deleted_at IS NULL
          RETURNING name
        `, [newGroupId, newPosition, itemId, socket.user.tenantId]);

        if (result.rows.length === 0) {
          socket.emit('error', { message: 'Item not found' });
          return;
        }

        // Log activity
        await query(`
          INSERT INTO activity_logs (tenant_id, user_id, board_id, item_id, action, details)
          VALUES ($1, $2, $3, $4, $5, $6)
        `, [
          socket.user.tenantId,
          userId,
          boardId,
          itemId,
          'item_moved',
          JSON.stringify({
            old_group_id: oldGroupId,
            new_group_id: newGroupId,
            old_position: oldPosition,
            new_position: newPosition,
            item_name: result.rows[0].name
          })
        ]);

        // Broadcast to other users
        socket.to(`board:${boardId}`).emit('item-moved', {
          boardId,
          itemId,
          newGroupId,
          newPosition,
          oldGroupId,
          oldPosition,
          movedBy: {
            userId,
            name
          },
          timestamp: new Date().toISOString()
        });

        // Confirm to sender
        socket.emit('item-move-confirmed', {
          itemId,
          newGroupId,
          newPosition,
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Item move error', {
          userId,
          error: error.message,
          data
        });
        socket.emit('error', { message: 'Failed to move item' });
      }
    });

    /**
     * NEW ITEM CREATED
     * Broadcast new item creation to all board users
     */
    socket.on('item-created', async (data) => {
      try {
        const { boardId, item } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          return;
        }

        // Broadcast to other users in the board
        socket.to(`board:${boardId}`).emit('item-created', {
          boardId,
          item: {
            ...item,
            createdBy: {
              userId,
              name,
              avatar: socket.user.avatar
            }
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Item created broadcast error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * ITEM DELETED
     * Broadcast item deletion to all board users
     */
    socket.on('item-deleted', async (data) => {
      try {
        const { boardId, itemId, itemName } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          return;
        }

        // Broadcast to other users in the board
        socket.to(`board:${boardId}`).emit('item-deleted', {
          boardId,
          itemId,
          itemName,
          deletedBy: {
            userId,
            name
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Item deleted broadcast error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * COMMENT ADDED
     * Real-time comment notifications
     */
    socket.on('comment-added', async (data) => {
      try {
        const { boardId, itemId, comment } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          return;
        }

        // Broadcast to other users in the board
        socket.to(`board:${boardId}`).emit('comment-added', {
          boardId,
          itemId,
          comment: {
            ...comment,
            user: {
              userId,
              name,
              avatar: socket.user.avatar
            }
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Comment added broadcast error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * COLUMN UPDATES
     * Broadcast column structure changes
     */
    socket.on('column-updated', async (data) => {
      try {
        const { boardId, columnId, changes } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          return;
        }

        // Check admin access for column changes
        const access = await checkBoardAccess(userId, boardId, 'write');
        if (!access.hasAccess || !['owner', 'admin', 'member'].includes(socket.user.role)) {
          socket.emit('error', { message: 'Insufficient permissions for column changes' });
          return;
        }

        // Broadcast to other users
        socket.to(`board:${boardId}`).emit('column-updated', {
          boardId,
          columnId,
          changes,
          updatedBy: {
            userId,
            name
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Column update broadcast error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * USER PRESENCE
     * Handle user activity and idle status
     */
    socket.on('user-activity', (data) => {
      try {
        const { boardId, activity } = data;

        if (!socket.currentBoardId || socket.currentBoardId !== boardId) {
          return;
        }

        socket.to(`board:${boardId}`).emit('user-activity', {
          boardId,
          userId,
          name,
          activity,
          timestamp: Date.now()
        });

        // Update user's last activity
        if (boardRooms.has(boardId)) {
          const boardUsers = boardRooms.get(boardId);
          if (boardUsers.has(userId)) {
            const userInfo = boardUsers.get(userId);
            userInfo.lastActivity = Date.now();
            userInfo.status = 'active';
          }
        }

      } catch (error) {
        logger.error('User activity error', {
          userId,
          error: error.message
        });
      }
    });

    /**
     * PING/PONG for connection health
     */
    socket.on('ping', () => {
      socket.emit('pong', { timestamp: Date.now() });
    });

    /**
     * ERROR HANDLING
     */
    socket.on('error', (error) => {
      logger.error('Socket error', {
        userId,
        socketId: socket.id,
        error: error.message
      });
    });

    /**
     * DISCONNECT HANDLER
     */
    socket.on('disconnect', (reason) => {
      try {
        logger.info('User disconnected', {
          userId,
          name,
          socketId: socket.id,
          reason
        });

        // Remove from active connections
        if (activeConnections.has(userId)) {
          activeConnections.get(userId).delete(socket.id);
          if (activeConnections.get(userId).size === 0) {
            activeConnections.delete(userId);
          }
        }

        // Handle board leave if user was in a board
        if (socket.currentBoardId) {
          handleBoardLeave(socket, socket.currentBoardId);
        }

        // Clean up typing indicators
        typingUsers.forEach((boardTyping, boardId) => {
          const keysToDelete = [];
          boardTyping.forEach((typing, key) => {
            if (typing.userId === userId) {
              keysToDelete.push(key);
            }
          });
          keysToDelete.forEach(key => boardTyping.delete(key));
        });

      } catch (error) {
        logger.error('Disconnect handler error', {
          userId,
          error: error.message
        });
      }
    });
  });

  // Cleanup inactive connections every 5 minutes
  setInterval(() => {
    cleanupInactiveConnections();
  }, 5 * 60 * 1000);
}

/**
 * Handle user leaving a board room
 */
function handleBoardLeave(socket, boardId) {
  const { userId, name } = socket.user;

  try {
    // Leave the socket room
    socket.leave(`board:${boardId}`);
    socket.currentBoardId = null;

    // Remove from board users tracking
    if (boardRooms.has(boardId)) {
      const boardUsers = boardRooms.get(boardId);
      boardUsers.delete(userId);

      // Notify others that user left
      socket.to(`board:${boardId}`).emit('user-left', {
        boardId,
        user: {
          userId,
          name
        },
        timestamp: new Date().toISOString()
      });

      // Clean up empty board room
      if (boardUsers.size === 0) {
        boardRooms.delete(boardId);
        // Clean up typing indicators for this board
        typingUsers.delete(boardId);
      }

      logger.info('User left board', {
        userId,
        boardId,
        remainingUsers: boardUsers.size
      });
    }

  } catch (error) {
    logger.error('Board leave error', {
      userId,
      boardId,
      error: error.message
    });
  }
}

/**
 * Clean up inactive connections and stale data
 */
function cleanupInactiveConnections() {
  const now = Date.now();
  const INACTIVE_THRESHOLD = 30 * 60 * 1000; // 30 minutes

  try {
    // Clean up stale board users
    boardRooms.forEach((boardUsers, boardId) => {
      const staleUsers = [];
      
      boardUsers.forEach((userInfo, userId) => {
        if (userInfo.lastActivity && (now - userInfo.lastActivity) > INACTIVE_THRESHOLD) {
          staleUsers.push(userId);
        }
      });

      staleUsers.forEach(userId => {
        boardUsers.delete(userId);
        logger.info('Cleaned up stale user from board', {
          userId,
          boardId
        });
      });

      // Remove empty board rooms
      if (boardUsers.size === 0) {
        boardRooms.delete(boardId);
        typingUsers.delete(boardId);
      }
    });

    // Clean up old typing indicators
    typingUsers.forEach((boardTyping, boardId) => {
      const keysToDelete = [];
      
      boardTyping.forEach((typing, key) => {
        if ((now - typing.startedAt) > 30000) { // 30 seconds
          keysToDelete.push(key);
        }
      });

      keysToDelete.forEach(key => boardTyping.delete(key));
    });

    logger.debug('Cleanup completed', {
      activeBoardRooms: boardRooms.size,
      activeConnections: activeConnections.size,
      typingBoards: typingUsers.size
    });

  } catch (error) {
    logger.error('Cleanup error', error);
  }
}

/**
 * Get statistics about active connections
 */
export function getConnectionStats() {
  return {
    totalConnections: activeConnections.size,
    totalBoardRooms: boardRooms.size,
    totalTypingUsers: Array.from(typingUsers.values()).reduce((sum, boardTyping) => sum + boardTyping.size, 0),
    timestamp: new Date().toISOString()
  };
}

/**
 * Broadcast message to all users in a board
 */
export function broadcastToBoard(io, boardId, event, data) {
  io.to(`board:${boardId}`).emit(event, {
    boardId,
    ...data,
    timestamp: new Date().toISOString()
  });
}

/**
 * Broadcast message to specific user across all their connections
 */
export function broadcastToUser(io, userId, event, data) {
  if (activeConnections.has(userId)) {
    const socketIds = activeConnections.get(userId);
    socketIds.forEach(socketId => {
      io.to(socketId).emit(event, {
        ...data,
        timestamp: new Date().toISOString()
      });
    });
  }
}