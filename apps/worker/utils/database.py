# apps/worker/utils/database.py
# Database helper utilities for Python automation worker

import asyncio
import json
import os
from datetime import datetime
from typing import Dict, List, Any, Optional
import asyncpg
from utils.logger import setup_logger

logger = setup_logger(__name__)

class DatabaseManager:
    """Database manager for automation worker"""
    
    def __init__(self):
        self.pool = None
        self.database_url = os.getenv("DATABASE_URL", "postgresql://crm_user:crm_pass123@localhost:5432/crm_platform")
    
    async def connect(self):
        """Establish database connection pool"""
        try:
            self.pool = await asyncpg.create_pool(
                self.database_url,
                min_size=2,
                max_size=10,
                command_timeout=30,
                server_settings={
                    'jit': 'off'  # Disable JIT for better compatibility
                }
            )
            logger.info("Database connection pool established")
        except Exception as e:
            logger.error(f"Failed to connect to database: {e}")
            raise
    
    async def disconnect(self):
        """Close database connection pool"""
        if self.pool:
            await self.pool.close()
            logger.info("Database connection pool closed")
    
    async def is_healthy(self) -> bool:
        """Check if database connection is healthy"""
        try:
            if not self.pool:
                return False
            
            async with self.pool.acquire() as conn:
                await conn.fetchval("SELECT 1")
                return True
        except Exception as e:
            logger.error(f"Database health check failed: {e}")
            return False
    
    async def get_automation(self, automation_id: str) -> Optional[Dict[str, Any]]:
        """Get automation by ID"""
        try:
            async with self.pool.acquire() as conn:
                row = await conn.fetchrow(
                    """
                    SELECT id, name, description, is_active, trigger_config, 
                           conditions, actions, execution_count, last_executed_at,
                           created_by, board_id, tenant_id
                    FROM automations 
                    WHERE id = $1 AND deleted_at IS NULL
                    """,
                    automation_id
                )
                
                if not row:
                    return None
                
                return {
                    'id': row['id'],
                    'name': row['name'],
                    'description': row['description'],
                    'is_active': row['is_active'],
                    'trigger_config': row['trigger_config'],
                    'conditions': row['conditions'],
                    'actions': row['actions'],
                    'execution_count': row['execution_count'],
                    'last_executed_at': row['last_executed_at'],
                    'created_by': row['created_by'],
                    'board_id': row['board_id'],
                    'tenant_id': row['tenant_id']
                }
        except Exception as e:
            logger.error(f"Error getting automation {automation_id}: {e}")
            return None
    
    async def get_item(self, item_id: str) -> Optional[Dict[str, Any]]:
        """Get item by ID with board info"""
        try:
            async with self.pool.acquire() as conn:
                row = await conn.fetchrow(
                    """
                    SELECT i.id, i.name, i.board_id, i.group_id, i.values, 
                           i.position, i.parent_id, i.created_by, i.tenant_id,
                           b.name as board_name, g.name as group_name
                    FROM items i
                    LEFT JOIN boards b ON i.board_id = b.id
                    LEFT JOIN groups g ON i.group_id = g.id
                    WHERE i.id = $1 AND i.deleted_at IS NULL
                    """,
                    item_id
                )
                
                if not row:
                    return None
                
                return {
                    'id': row['id'],
                    'name': row['name'],
                    'board_id': row['board_id'],
                    'group_id': row['group_id'],
                    'values': row['values'] or {},
                    'position': row['position'],
                    'parent_id': row['parent_id'],
                    'created_by': row['created_by'],
                    'tenant_id': row['tenant_id'],
                    'board_name': row['board_name'],
                    'group_name': row['group_name']
                }
        except Exception as e:
            logger.error(f"Error getting item {item_id}: {e}")
            return None
    
    async def get_user(self, user_id: str) -> Optional[Dict[str, Any]]:
        """Get user by ID"""
        try:
            async with self.pool.acquire() as conn:
                row = await conn.fetchrow(
                    """
                    SELECT id, email, name, avatar, is_active
                    FROM users 
                    WHERE id = $1 AND deleted_at IS NULL
                    """,
                    user_id
                )
                
                if not row:
                    return None
                
                return {
                    'id': row['id'],
                    'email': row['email'],
                    'name': row['name'],
                    'avatar': row['avatar'],
                    'is_active': row['is_active']
                }
        except Exception as e:
            logger.error(f"Error getting user {user_id}: {e}")
            return None
    
    async def update_item_values(self, item_id: str, values: Dict[str, Any]) -> bool:
        """Update item column values"""
        try:
            async with self.pool.acquire() as conn:
                await conn.execute(
                    """
                    UPDATE items 
                    SET values = $1, updated_at = NOW()
                    WHERE id = $2 AND deleted_at IS NULL
                    """,
                    json.dumps(values),
                    item_id
                )
                return True
        except Exception as e:
            logger.error(f"Error updating item values {item_id}: {e}")
            return False
    
    async def create_item(self, item_data: Dict[str, Any]) -> Optional[str]:
        """Create new item"""
        try:
            async with self.pool.acquire() as conn:
                # Get next position
                next_position = await conn.fetchval(
                    """
                    SELECT COALESCE(MAX(position), -1) + 1 
                    FROM items 
                    WHERE group_id = $1 AND deleted_at IS NULL
                    """,
                    item_data['group_id']
                )
                
                # Create item
                item_id = await conn.fetchval(
                    """
                    INSERT INTO items (tenant_id, board_id, group_id, name, position, values, created_by)
                    VALUES ((SELECT tenant_id FROM boards WHERE id = $1), $1, $2, $3, $4, $5, $6)
                    RETURNING id
                    """,
                    item_data['board_id'],
                    item_data['group_id'],
                    item_data['name'],
                    next_position,
                    json.dumps(item_data.get('values', {})),
                    item_data['created_by']
                )
                
                return str(item_id)
        except Exception as e:
            logger.error(f"Error creating item: {e}")
            return None
    
    async def move_item(self, item_id: str, target_group_id: str, target_board_id: str = None) -> bool:
        """Move item to different group/board"""
        try:
            async with self.pool.acquire() as conn:
                # Get next position in target group
                next_position = await conn.fetchval(
                    """
                    SELECT COALESCE(MAX(position), -1) + 1 
                    FROM items 
                    WHERE group_id = $1 AND deleted_at IS NULL
                    """,
                    target_group_id
                )
                
                # Update item
                update_query = """
                UPDATE items 
                SET group_id = $1, position = $2, updated_at = NOW()
                """
                params = [target_group_id, next_position]
                
                if target_board_id:
                    update_query += ", board_id = $3"
                    params.append(target_board_id)
                
                update_query += " WHERE id = $" + str(len(params) + 1)
                params.append(item_id)
                
                await conn.execute(update_query, *params)
                return True
        except Exception as e:
            logger.error(f"Error moving item {item_id}: {e}")
            return False
    
    async def add_comment(self, comment_data: Dict[str, Any]) -> Optional[str]:
        """Add comment to item"""
        try:
            async with self.pool.acquire() as conn:
                comment_id = await conn.fetchval(
                    """
                    INSERT INTO comments (tenant_id, item_id, user_id, content)
                    VALUES (
                        (SELECT tenant_id FROM items WHERE id = $1), 
                        $1, $2, $3
                    )
                    RETURNING id
                    """,
                    comment_data['item_id'],
                    comment_data['user_id'],
                    comment_data['content']
                )
                
                return str(comment_id)
        except Exception as e:
            logger.error(f"Error adding comment: {e}")
            return None
    
    async def create_notification(self, notification_data: Dict[str, Any]) -> bool:
        """Create in-app notification"""
        try:
            async with self.pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO notifications (tenant_id, user_id, type, title, body, 
                                             board_id, item_id, metadata)
                    VALUES (
                        (SELECT tm.tenant_id FROM tenant_memberships tm WHERE tm.user_id = $1 LIMIT 1),
                        $1, $2, $3, $4, $5, $6, $7
                    )
                    """,
                    notification_data['user_id'],
                    notification_data['type'],
                    notification_data['title'],
                    notification_data['body'],
                    notification_data.get('board_id'),
                    notification_data.get('item_id'),
                    json.dumps(notification_data.get('metadata', {}))
                )
                return True
        except Exception as e:
            logger.error(f"Error creating notification: {e}")
            return False
    
    async def queue_email(self, email_data: Dict[str, Any]) -> bool:
        """Queue email for sending (placeholder)"""
        try:
            # In a real implementation, this would queue the email
            # For now, just log it
            logger.info(f"Email queued: {email_data}")
            return True
        except Exception as e:
            logger.error(f"Error queuing email: {e}")
            return False
    
    async def log_slack_message(self, slack_data: Dict[str, Any]) -> bool:
        """Log Slack message (mock)"""
        try:
            logger.info(f"Slack message: {slack_data}")
            return True
        except Exception as e:
            logger.error(f"Error logging Slack message: {e}")
            return False
    
    async def increment_automation_count(self, automation_id: str) -> bool:
        """Increment automation execution count"""
        try:
            async with self.pool.acquire() as conn:
                await conn.execute(
                    """
                    UPDATE automations 
                    SET execution_count = execution_count + 1, 
                        last_executed_at = NOW()
                    WHERE id = $1
                    """,
                    automation_id
                )
                return True
        except Exception as e:
            logger.error(f"Error incrementing automation count {automation_id}: {e}")
            return False
    
    async def log_automation_execution(self, automation_id: str, item_id: str, status: str,
                                     error_message: Optional[str] = None,
                                     execution_time_ms: Optional[int] = None,
                                     triggered_by: Optional[str] = None) -> bool:
        """Log automation execution result"""
        try:
            async with self.pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO automation_logs (tenant_id, automation_id, item_id, status, 
                                               error_message, execution_time, triggered_by)
                    VALUES (
                        (SELECT tenant_id FROM automations WHERE id = $1),
                        $1, $2, $3, $4, $5, $6
                    )
                    """,
                    automation_id,
                    item_id,
                    status,
                    error_message,
                    execution_time_ms,
                    triggered_by
                )
                return True
        except Exception as e:
            logger.error(f"Error logging automation execution: {e}")
            return False
    
    async def get_automation_logs(self, automation_id: str, limit: int = 50) -> List[Dict[str, Any]]:
        """Get automation execution logs"""
        try:
            async with self.pool.acquire() as conn:
                rows = await conn.fetch(
                    """
                    SELECT al.id, al.status, al.error_message, al.execution_time,
                           al.created_at, al.triggered_by,
                           i.name as item_name, u.name as triggered_by_name
                    FROM automation_logs al
                    LEFT JOIN items i ON al.item_id = i.id
                    LEFT JOIN users u ON al.triggered_by = u.id
                    WHERE al.automation_id = $1
                    ORDER BY al.created_at DESC
                    LIMIT $2
                    """,
                    automation_id,
                    limit
                )
                
                return [
                    {
                        'id': row['id'],
                        'status': row['status'],
                        'error_message': row['error_message'],
                        'execution_time': row['execution_time'],
                        'created_at': row['created_at'],
                        'triggered_by': row['triggered_by'],
                        'item_name': row['item_name'],
                        'triggered_by_name': row['triggered_by_name']
                    }
                    for row in rows
                ]
        except Exception as e:
            logger.error(f"Error getting automation logs {automation_id}: {e}")
            return []