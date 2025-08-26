# apps/worker/rules/engine.py
# Rule engine for processing WHEN/IF/THEN automation rules

import asyncio
import json
import re
from datetime import datetime, timedelta
from typing import Dict, List, Any, Optional, Union
from dateutil.parser import parse as parse_date
from croniter import croniter
from utils.logger import setup_logger

logger = setup_logger(__name__)

class RuleEngine:
    """Engine for processing automation rules with WHEN/IF/THEN logic"""
    
    def __init__(self, db_manager):
        self.db_manager = db_manager
        
        # Supported trigger types
        self.trigger_handlers = {
            'item_created': self._handle_item_created,
            'item_updated': self._handle_item_updated,
            'column_changed': self._handle_column_changed,
            'status_changed': self._handle_status_changed,
            'date_arrived': self._handle_date_arrived,
            'schedule': self._handle_schedule,
            'board_updated': self._handle_board_updated,
        }
        
        # Supported condition operators
        self.condition_operators = {
            'equals': self._op_equals,
            'not_equals': self._op_not_equals,
            'contains': self._op_contains,
            'not_contains': self._op_not_contains,
            'greater_than': self._op_greater_than,
            'less_than': self._op_less_than,
            'greater_equal': self._op_greater_equal,
            'less_equal': self._op_less_equal,
            'is_empty': self._op_is_empty,
            'is_not_empty': self._op_is_not_empty,
            'changed_to': self._op_changed_to,
            'changed_from': self._op_changed_from,
            'in_list': self._op_in_list,
            'not_in_list': self._op_not_in_list,
            'matches_regex': self._op_matches_regex,
        }

    async def process_automation(self, automation: Dict[str, Any], item: Dict[str, Any], 
                               trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Process a complete automation rule"""
        try:
            logger.info(f"Processing automation {automation['id']} for item {item['id']}")
            
            # Parse automation configuration
            trigger_config = automation.get('trigger_config', {})
            conditions = automation.get('conditions', [])
            actions = automation.get('actions', [])
            
            # Check if trigger matches
            trigger_result = await self._evaluate_trigger(
                trigger_config, item, trigger_data, user_id
            )
            
            if not trigger_result['matched']:
                return {
                    'success': True,
                    'triggered': False,
                    'reason': trigger_result.get('reason', 'Trigger condition not met'),
                    'actions': []
                }
            
            # Evaluate conditions if any
            if conditions:
                condition_result = await self._evaluate_conditions(
                    conditions, item, trigger_data
                )
                
                if not condition_result['passed']:
                    return {
                        'success': True,
                        'triggered': False,
                        'reason': f"Conditions not met: {condition_result.get('reason', 'Unknown')}",
                        'actions': []
                    }
            
            # Process actions
            processed_actions = await self._process_actions(
                actions, item, trigger_data, automation, user_id
            )
            
            # Update automation execution count
            await self.db_manager.increment_automation_count(automation['id'])
            
            return {
                'success': True,
                'triggered': True,
                'actions': processed_actions,
                'execution_time': datetime.utcnow().isoformat()
            }
            
        except Exception as e:
            logger.error(f"Error processing automation {automation.get('id')}: {e}")
            return {
                'success': False,
                'error': str(e),
                'triggered': False,
                'actions': []
            }

    async def test_rule(self, rule: Dict[str, Any], item_id: str, board_id: str,
                       tenant_id: str, user_id: str, previous_values: Dict[str, Any],
                       new_values: Dict[str, Any]) -> Dict[str, Any]:
        """Test a rule without executing actions"""
        try:
            # Get item data
            item = await self.db_manager.get_item(item_id)
            if not item:
                return {
                    'success': False,
                    'error': f'Item {item_id} not found'
                }
            
            # Create mock automation from rule
            automation = {
                'id': 'test-rule',
                'trigger_config': rule.get('when', {}),
                'conditions': rule.get('if', []),
                'actions': rule.get('then', []),
            }
            
            # Create trigger data
            trigger_data = {
                'previous_values': previous_values,
                'new_values': new_values,
                'changed_columns': list(set(new_values.keys()) - set(previous_values.keys()))
            }
            
            # Process without executing actions
            result = await self.process_automation(automation, item, trigger_data, user_id)
            
            return {
                'success': result['success'],
                'actions': result.get('actions', []),
                'errors': [result.get('error')] if result.get('error') else [],
                'details': {
                    'triggered': result.get('triggered', False),
                    'reason': result.get('reason'),
                }
            }
            
        except Exception as e:
            logger.error(f"Error testing rule: {e}")
            return {
                'success': False,
                'errors': [str(e)],
                'actions': []
            }

    async def validate_rule(self, rule: Dict[str, Any]) -> Dict[str, Any]:
        """Validate rule syntax and structure"""
        errors = []
        warnings = []
        
        try:
            # Validate structure
            if 'when' not in rule:
                errors.append("Rule must have a 'when' trigger")
            
            if 'then' not in rule:
                errors.append("Rule must have a 'then' action")
            
            # Validate trigger
            when_clause = rule.get('when', {})
            if not when_clause.get('event'):
                errors.append("Trigger must specify an event type")
            elif when_clause['event'] not in self.trigger_handlers:
                errors.append(f"Unsupported trigger type: {when_clause['event']}")
            
            # Validate conditions
            if_clause = rule.get('if', [])
            if if_clause:
                for i, condition in enumerate(if_clause):
                    if not condition.get('column'):
                        errors.append(f"Condition {i+1} must specify a column")
                    if not condition.get('operator'):
                        errors.append(f"Condition {i+1} must specify an operator")
                    elif condition['operator'] not in self.condition_operators:
                        errors.append(f"Condition {i+1}: unsupported operator '{condition['operator']}'")
            
            # Validate actions
            then_clause = rule.get('then', [])
            if not then_clause:
                errors.append("Rule must have at least one action")
            
            for i, action in enumerate(then_clause):
                if not action.get('action'):
                    errors.append(f"Action {i+1} must specify an action type")
                
                # Check for required settings based on action type
                action_type = action.get('action')
                settings = action.get('settings', {})
                
                if action_type == 'send_email':
                    if not settings.get('email_to') and not settings.get('notify_assignee'):
                        warnings.append(f"Action {i+1}: Email action should specify recipients")
                
                elif action_type == 'update_column':
                    if not action.get('column'):
                        errors.append(f"Action {i+1}: Column update must specify target column")
            
            return {
                'valid': len(errors) == 0,
                'errors': errors,
                'warnings': warnings
            }
            
        except Exception as e:
            logger.error(f"Error validating rule: {e}")
            return {
                'valid': False,
                'errors': [f"Validation error: {str(e)}"],
                'warnings': []
            }

    async def _evaluate_trigger(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                              trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Evaluate if trigger condition is met"""
        trigger_type = trigger_config.get('type')
        
        if trigger_type not in self.trigger_handlers:
            return {
                'matched': False,
                'reason': f'Unsupported trigger type: {trigger_type}'
            }
        
        handler = self.trigger_handlers[trigger_type]
        return await handler(trigger_config, item, trigger_data, user_id)

    async def _evaluate_conditions(self, conditions: List[Dict[str, Any]], item: Dict[str, Any],
                                 trigger_data: Dict[str, Any]) -> Dict[str, Any]:
        """Evaluate all conditions with AND/OR logic"""
        if not conditions:
            return {'passed': True}
        
        results = []
        current_group = []
        current_operator = 'AND'  # Default
        
        for condition in conditions:
            # Evaluate individual condition
            result = await self._evaluate_condition(condition, item, trigger_data)
            
            # Handle logical operators
            logical_op = condition.get('logical_operator', 'AND')
            
            if logical_op != current_operator and current_group:
                # Process current group
                group_result = all(current_group) if current_operator == 'AND' else any(current_group)
                results.append(group_result)
                current_group = []
            
            current_group.append(result['passed'])
            current_operator = logical_op
        
        # Process final group
        if current_group:
            group_result = all(current_group) if current_operator == 'AND' else any(current_group)
            results.append(group_result)
        
        # Combine all results (default AND)
        final_result = all(results) if results else True
        
        return {
            'passed': final_result,
            'reason': 'Conditions evaluated' if final_result else 'One or more conditions failed'
        }

    async def _evaluate_condition(self, condition: Dict[str, Any], item: Dict[str, Any],
                                trigger_data: Dict[str, Any]) -> Dict[str, Any]:
        """Evaluate a single condition"""
        try:
            column_id = condition.get('column_id') or condition.get('column')
            operator = condition.get('operator')
            expected_value = condition.get('value')
            
            if not all([column_id, operator]):
                return {
                    'passed': False,
                    'reason': 'Missing column or operator'
                }
            
            # Get current value from item
            current_value = item.get('values', {}).get(column_id)
            
            # Get previous value for change-based operators
            previous_value = trigger_data.get('previous_values', {}).get(column_id)
            
            # Apply operator
            if operator not in self.condition_operators:
                return {
                    'passed': False,
                    'reason': f'Unsupported operator: {operator}'
                }
            
            op_func = self.condition_operators[operator]
            result = op_func(current_value, expected_value, previous_value)
            
            return {
                'passed': result,
                'reason': f'{column_id} {operator} {expected_value} = {result}'
            }
            
        except Exception as e:
            logger.error(f"Error evaluating condition: {e}")
            return {
                'passed': False,
                'reason': f'Condition evaluation error: {str(e)}'
            }

    async def _process_actions(self, actions: List[Dict[str, Any]], item: Dict[str, Any],
                             trigger_data: Dict[str, Any], automation: Dict[str, Any],
                             user_id: str) -> List[Dict[str, Any]]:
        """Process all actions for the automation"""
        processed_actions = []
        
        for action in actions:
            try:
                action_result = {
                    'type': action.get('type'),
                    'success': True,
                    'details': {}
                }
                
                # Process different action types
                action_type = action.get('type')
                
                if action_type == 'update_column':
                    result = await self._action_update_column(action, item, trigger_data)
                elif action_type == 'send_email':
                    result = await self._action_send_email(action, item, automation, user_id)
                elif action_type == 'send_notification':
                    result = await self._action_send_notification(action, item, automation, user_id)
                elif action_type == 'post_to_slack':
                    result = await self._action_post_slack(action, item, automation, user_id)
                elif action_type == 'create_item':
                    result = await self._action_create_item(action, item, automation, user_id)
                elif action_type == 'move_item':
                    result = await self._action_move_item(action, item, automation, user_id)
                elif action_type == 'set_date':
                    result = await self._action_set_date(action, item, trigger_data)
                elif action_type == 'add_comment':
                    result = await self._action_add_comment(action, item, automation, user_id)
                else:
                    result = {
                        'success': False,
                        'error': f'Unsupported action type: {action_type}'
                    }
                
                action_result.update(result)
                processed_actions.append(action_result)
                
            except Exception as e:
                logger.error(f"Error processing action {action.get('type')}: {e}")
                processed_actions.append({
                    'type': action.get('type'),
                    'success': False,
                    'error': str(e)
                })
        
        return processed_actions

    # Trigger Handlers
    async def _handle_item_created(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                                 trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Handle item creation trigger"""
        return {'matched': True, 'reason': 'Item was created'}

    async def _handle_item_updated(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                                 trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Handle item update trigger"""
        return {'matched': True, 'reason': 'Item was updated'}

    async def _handle_column_changed(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                                   trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Handle specific column change trigger"""
        target_column = trigger_config.get('column_id')
        changed_columns = trigger_data.get('changed_columns', [])
        
        if target_column and target_column in changed_columns:
            return {'matched': True, 'reason': f'Column {target_column} was changed'}
        
        return {'matched': False, 'reason': f'Column {target_column} was not changed'}

    async def _handle_status_changed(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                                   trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Handle status change trigger (legacy)"""
        # Treat as column change for status column
        trigger_config['column_id'] = 'status'
        return await self._handle_column_changed(trigger_config, item, trigger_data, user_id)

    async def _handle_date_arrived(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                                 trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Handle date arrival trigger"""
        # This would typically be triggered by a scheduled job
        return {'matched': True, 'reason': 'Date trigger activated'}

    async def _handle_schedule(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                             trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Handle scheduled trigger"""
        schedule_time = trigger_config.get('schedule_time')
        
        if schedule_time:
            # Validate cron expression
            try:
                cron = croniter(schedule_time)
                return {'matched': True, 'reason': f'Schedule trigger: {schedule_time}'}
            except Exception:
                return {'matched': False, 'reason': f'Invalid cron expression: {schedule_time}'}
        
        return {'matched': False, 'reason': 'No schedule time specified'}

    async def _handle_board_updated(self, trigger_config: Dict[str, Any], item: Dict[str, Any],
                                  trigger_data: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Handle board update trigger"""
        return {'matched': True, 'reason': 'Board was updated'}

    # Condition Operators
    def _op_equals(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Equals operator"""
        return current == expected

    def _op_not_equals(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Not equals operator"""
        return current != expected

    def _op_contains(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Contains operator"""
        if isinstance(current, str) and isinstance(expected, str):
            return expected.lower() in current.lower()
        return expected in current if current else False

    def _op_not_contains(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Not contains operator"""
        return not self._op_contains(current, expected, previous)

    def _op_greater_than(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Greater than operator"""
        try:
            return float(current) > float(expected)
        except (ValueError, TypeError):
            return False

    def _op_less_than(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Less than operator"""
        try:
            return float(current) < float(expected)
        except (ValueError, TypeError):
            return False

    def _op_greater_equal(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Greater than or equal operator"""
        try:
            return float(current) >= float(expected)
        except (ValueError, TypeError):
            return False

    def _op_less_equal(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Less than or equal operator"""
        try:
            return float(current) <= float(expected)
        except (ValueError, TypeError):
            return False

    def _op_is_empty(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Is empty operator"""
        return current is None or current == "" or current == []

    def _op_is_not_empty(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Is not empty operator"""
        return not self._op_is_empty(current, expected, previous)

    def _op_changed_to(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Changed to operator"""
        return current == expected and previous != expected

    def _op_changed_from(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Changed from operator"""
        return previous == expected and current != expected

    def _op_in_list(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """In list operator"""
        if isinstance(expected, list):
            return current in expected
        return False

    def _op_not_in_list(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Not in list operator"""
        return not self._op_in_list(current, expected, previous)

    def _op_matches_regex(self, current: Any, expected: Any, previous: Any = None) -> bool:
        """Matches regex operator"""
        try:
            if isinstance(current, str) and isinstance(expected, str):
                return bool(re.match(expected, current))
            return False
        except re.error:
            return False

    # Action Handlers
    async def _action_update_column(self, action: Dict[str, Any], item: Dict[str, Any],
                                  trigger_data: Dict[str, Any]) -> Dict[str, Any]:
        """Update column value action"""
        try:
            column_id = action.get('column_id') or action.get('column')
            new_value = action.get('value')
            
            if not column_id:
                return {'success': False, 'error': 'No column specified'}
            
            # Update item values
            current_values = item.get('values', {}).copy()
            current_values[column_id] = new_value
            
            # Update in database
            await self.db_manager.update_item_values(item['id'], current_values)
            
            return {
                'success': True,
                'details': {
                    'column': column_id,
                    'old_value': item.get('values', {}).get(column_id),
                    'new_value': new_value
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}

    async def _action_send_email(self, action: Dict[str, Any], item: Dict[str, Any],
                               automation: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Send email action"""
        try:
            settings = action.get('settings', {})
            email_to = settings.get('email_to', [])
            subject = settings.get('email_subject', f'Automation: {automation.get("name", "Untitled")}')
            body = settings.get('email_body', f'Item "{item.get("name")}" triggered automation.')
            
            # Handle notify assignee
            if settings.get('notify_assignee'):
                # Get assignee from item values (assuming person column)
                assignee_columns = ['person', 'assignee', 'assigned_to']
                for col in assignee_columns:
                    if col in item.get('values', {}):
                        assignee_id = item['values'][col]
                        if assignee_id:
                            assignee = await self.db_manager.get_user(assignee_id)
                            if assignee:
                                email_to.append(assignee['email'])
                        break
            
            if not email_to:
                return {'success': False, 'error': 'No recipients specified'}
            
            # Template variables for email content
            template_vars = {
                'item_name': item.get('name', 'Untitled'),
                'board_name': item.get('board_name', 'Unknown Board'),
                'automation_name': automation.get('name', 'Automation'),
                'user_name': 'System',  # TODO: Get user name
                'date': datetime.now().strftime('%Y-%m-%d %H:%M:%S')
            }
            
            # Replace template variables in subject and body
            for var, value in template_vars.items():
                subject = subject.replace(f'{{{var}}}', str(value))
                body = body.replace(f'{{{var}}}', str(value))
            
            # Send email (placeholder - implement actual email sending)
            await self.db_manager.queue_email({
                'to': email_to,
                'subject': subject,
                'body': body,
                'item_id': item['id'],
                'automation_id': automation.get('id')
            })
            
            return {
                'success': True,
                'details': {
                    'recipients': email_to,
                    'subject': subject
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}

    async def _action_send_notification(self, action: Dict[str, Any], item: Dict[str, Any],
                                      automation: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Send in-app notification action"""
        try:
            settings = action.get('settings', {})
            title = settings.get('notification_title', f'Automation: {automation.get("name")}')
            body = settings.get('notification_body', f'Item "{item.get("name")}" updated')
            
            recipients = []
            
            # Handle notify assignee
            if settings.get('notify_assignee'):
                assignee_columns = ['person', 'assignee', 'assigned_to']
                for col in assignee_columns:
                    if col in item.get('values', {}):
                        assignee_id = item['values'][col]
                        if assignee_id:
                            recipients.append(assignee_id)
                        break
            
            # Add specific recipients
            if settings.get('recipients'):
                recipients.extend(settings['recipients'])
            
            if not recipients:
                return {'success': False, 'error': 'No recipients specified'}
            
            # Create notifications
            for recipient_id in recipients:
                await self.db_manager.create_notification({
                    'user_id': recipient_id,
                    'type': 'automation',
                    'title': title,
                    'body': body,
                    'board_id': item.get('board_id'),
                    'item_id': item['id'],
                    'metadata': {
                        'automation_id': automation.get('id'),
                        'automation_name': automation.get('name')
                    }
                })
            
            return {
                'success': True,
                'details': {
                    'recipients': recipients,
                    'title': title
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}

    async def _action_post_slack(self, action: Dict[str, Any], item: Dict[str, Any],
                               automation: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Post to Slack action (mock implementation)"""
        try:
            settings = action.get('settings', {})
            channel = settings.get('slack_channel', '#general')
            message = settings.get('slack_message', f'Item "{item.get("name")}" updated')
            
            # Mock Slack posting - in real implementation, use Slack SDK
            await self.db_manager.log_slack_message({
                'channel': channel,
                'message': message,
                'item_id': item['id'],
                'automation_id': automation.get('id')
            })
            
            return {
                'success': True,
                'details': {
                    'channel': channel,
                    'message': message
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}

    async def _action_create_item(self, action: Dict[str, Any], item: Dict[str, Any],
                                automation: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Create new item action"""
        try:
            settings = action.get('settings', {})
            template = settings.get('item_template', {})
            target_board_id = settings.get('target_board_id', item.get('board_id'))
            target_group_id = settings.get('target_group_id')
            
            # Create item data
            new_item_data = {
                'name': template.get('name', f'Auto-created from {item.get("name")}'),
                'board_id': target_board_id,
                'group_id': target_group_id,
                'values': template.get('values', {}),
                'created_by': user_id
            }
            
            # Create the item
            new_item_id = await self.db_manager.create_item(new_item_data)
            
            return {
                'success': True,
                'details': {
                    'new_item_id': new_item_id,
                    'board_id': target_board_id
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}

    async def _action_move_item(self, action: Dict[str, Any], item: Dict[str, Any],
                              automation: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Move item to different group/board action"""
        try:
            settings = action.get('settings', {})
            target_group_id = settings.get('target_group_id')
            target_board_id = settings.get('target_board_id', item.get('board_id'))
            
            if not target_group_id:
                return {'success': False, 'error': 'No target group specified'}
            
            # Update item location
            await self.db_manager.move_item(item['id'], target_group_id, target_board_id)
            
            return {
                'success': True,
                'details': {
                    'old_group_id': item.get('group_id'),
                    'new_group_id': target_group_id,
                    'board_id': target_board_id
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}

    async def _action_set_date(self, action: Dict[str, Any], item: Dict[str, Any],
                             trigger_data: Dict[str, Any]) -> Dict[str, Any]:
        """Set date column action"""
        try:
            settings = action.get('settings', {})
            date_column = settings.get('date_column')
            date_offset = settings.get('date_offset', 0)  # Days to add/subtract
            
            if not date_column:
                return {'success': False, 'error': 'No date column specified'}
            
            # Calculate new date
            base_date = datetime.now()
            new_date = base_date + timedelta(days=date_offset)
            
            # Update item values
            current_values = item.get('values', {}).copy()
            current_values[date_column] = new_date.isoformat()
            
            await self.db_manager.update_item_values(item['id'], current_values)
            
            return {
                'success': True,
                'details': {
                    'column': date_column,
                    'date': new_date.isoformat(),
                    'offset_days': date_offset
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}

    async def _action_add_comment(self, action: Dict[str, Any], item: Dict[str, Any],
                                automation: Dict[str, Any], user_id: str) -> Dict[str, Any]:
        """Add comment to item action"""
        try:
            settings = action.get('settings', {})
            comment_text = settings.get('comment_text', f'Automation "{automation.get("name")}" executed')
            
            # Template variables
            template_vars = {
                'item_name': item.get('name', 'Untitled'),
                'automation_name': automation.get('name', 'Automation'),
                'date': datetime.now().strftime('%Y-%m-%d %H:%M:%S')
            }
            
            # Replace template variables
            for var, value in template_vars.items():
                comment_text = comment_text.replace(f'{{{var}}}', str(value))
            
            # Add comment
            comment_id = await self.db_manager.add_comment({
                'item_id': item['id'],
                'user_id': user_id,
                'content': comment_text,
                'is_system': True
            })
            
            return {
                'success': True,
                'details': {
                    'comment_id': comment_id,
                    'content': comment_text
                }
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}