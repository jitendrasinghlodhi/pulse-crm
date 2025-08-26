-- database/seed.sql
-- Sample data for testing and development
-- Run this after schema creation

-- Insert sample users (passwords are bcrypt hashed 'password123')
INSERT INTO users (id, email, password, name, is_active, created_at, updated_at) VALUES
('550e8400-e29b-41d4-a716-446655440001', 'admin@example.com', '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewdBPj2fVjg0J.m6', 'Admin User', true, NOW(), NOW()),
('550e8400-e29b-41d4-a716-446655440002', 'member@example.com', '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewdBPj2fVjg0J.m6', 'Team Member', true, NOW(), NOW()),
('550e8400-e29b-41d4-a716-446655440003', 'viewer@example.com', '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewdBPj2fVjg0J.m6', 'John Viewer', true, NOW(), NOW());

-- Insert sample tenant/workspace
INSERT INTO tenants (id, name, slug, settings, created_at, updated_at) VALUES
('660e8400-e29b-41d4-a716-446655440001', 'Demo Company', 'demo-company', '{"allow_guest_access": false, "default_board_permission": "members"}', NOW(), NOW());

-- Insert tenant memberships (assign users to workspace)
INSERT INTO tenant_memberships (tenant_id, user_id, role, joined_at, created_at, updated_at) VALUES
('660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440001', 'owner', NOW(), NOW(), NOW()),
('660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440002', 'member', NOW(), NOW(), NOW()),
('660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440003', 'viewer', NOW(), NOW(), NOW());

-- Insert sample boards
INSERT INTO boards (id, tenant_id, name, description, color, owner_id, position, settings, created_at, updated_at) VALUES
('770e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', 'Marketing Campaign', 'Track marketing initiatives and campaigns', '#ff6b6b', '550e8400-e29b-41d4-a716-446655440001', 0, '{"show_group_summary": true, "allow_comments": true}', NOW(), NOW()),
('770e8400-e29b-41d4-a716-446655440002', '660e8400-e29b-41d4-a716-446655440001', 'Product Development', 'Manage product features and releases', '#4ecdc4', '550e8400-e29b-41d4-a716-446655440001', 1, '{"show_group_summary": true, "allow_comments": true}', NOW(), NOW()),
('770e8400-e29b-41d4-a716-446655440003', '660e8400-e29b-41d4-a716-446655440001', 'Customer Support', 'Handle customer issues and feedback', '#45b7d1', '550e8400-e29b-41d4-a716-446655440002', 2, '{"show_group_summary": true, "allow_comments": true}', NOW(), NOW());

-- Insert sample groups
INSERT INTO groups (id, tenant_id, board_id, name, color, position, created_at, updated_at) VALUES
('880e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'Q1 Campaigns', '#ff6b6b', 0, NOW(), NOW()),
('880e8400-e29b-41d4-a716-446655440002', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'Q2 Campaigns', '#ff8e6b', 1, NOW(), NOW()),
('880e8400-e29b-41d4-a716-446655440003', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', 'Core Features', '#4ecdc4', 0, NOW(), NOW()),
('880e8400-e29b-41d4-a716-446655440004', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', 'Bug Fixes', '#96ceb4', 1, NOW(), NOW()),
('880e8400-e29b-41d4-a716-446655440005', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440003', 'Open Tickets', '#45b7d1', 0, NOW(), NOW());

-- Insert sample columns
INSERT INTO columns (id, tenant_id, board_id, name, type, settings, position, width, created_at, updated_at) VALUES
-- Marketing Campaign Board Columns
('990e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'Status', 'status', '{"options": [{"id": "not_started", "label": "Not Started", "color": "#c4c4c4"}, {"id": "in_progress", "label": "In Progress", "color": "#fdcb6e"}, {"id": "review", "label": "Review", "color": "#6c5ce7"}, {"id": "done", "label": "Done", "color": "#00b894"}]}', 0, 120, NOW(), NOW()),
('990e8400-e29b-41d4-a716-446655440002', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'Assignee', 'person', '{"allow_multiple": false}', 1, 150, NOW(), NOW()),
('990e8400-e29b-41d4-a716-446655440003', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'Due Date', 'date', '{"date_format": "MMM DD, YYYY"}', 2, 120, NOW(), NOW()),
('990e8400-e29b-41d4-a716-446655440004', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'Priority', 'status', '{"options": [{"id": "low", "label": "Low", "color": "#00b894"}, {"id": "medium", "label": "Medium", "color": "#fdcb6e"}, {"id": "high", "label": "High", "color": "#e17055"}, {"id": "critical", "label": "Critical", "color": "#d63031"}]}', 3, 100, NOW(), NOW()),
-- Product Development Board Columns
('990e8400-e29b-41d4-a716-446655440005', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', 'Status', 'status', '{"options": [{"id": "backlog", "label": "Backlog", "color": "#c4c4c4"}, {"id": "development", "label": "Development", "color": "#fdcb6e"}, {"id": "testing", "label": "Testing", "color": "#6c5ce7"}, {"id": "deployed", "label": "Deployed", "color": "#00b894"}]}', 0, 120, NOW(), NOW()),
('990e8400-e29b-41d4-a716-446655440006', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', 'Developer', 'person', '{"allow_multiple": false}', 1, 150, NOW(), NOW()),
('990e8400-e29b-41d4-a716-446655440007', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', 'Story Points', 'number', '{"number_format": "number"}', 2, 100, NOW(), NOW());

-- Insert sample items
INSERT INTO items (id, tenant_id, board_id, group_id, name, position, values, created_by, created_at, updated_at) VALUES
-- Marketing Campaign Items
('aa0e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', '880e8400-e29b-41d4-a716-446655440001', 'Social Media Campaign Launch', 0, '{"990e8400-e29b-41d4-a716-446655440001": "in_progress", "990e8400-e29b-41d4-a716-446655440002": "550e8400-e29b-41d4-a716-446655440002", "990e8400-e29b-41d4-a716-446655440003": "2024-02-15", "990e8400-e29b-41d4-a716-446655440004": "high"}', '550e8400-e29b-41d4-a716-446655440001', NOW(), NOW()),
('aa0e8400-e29b-41d4-a716-446655440002', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', '880e8400-e29b-41d4-a716-446655440001', 'Email Newsletter Design', 1, '{"990e8400-e29b-41d4-a716-446655440001": "done", "990e8400-e29b-41d4-a716-446655440002": "550e8400-e29b-41d4-a716-446655440002", "990e8400-e29b-41d4-a716-446655440003": "2024-01-30", "990e8400-e29b-41d4-a716-446655440004": "medium"}', '550e8400-e29b-41d4-a716-446655440001', NOW(), NOW()),
('aa0e8400-e29b-41d4-a716-446655440003', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', '880e8400-e29b-41d4-a716-446655440001', 'Content Calendar Planning', 2, '{"990e8400-e29b-41d4-a716-446655440001": "not_started", "990e8400-e29b-41d4-a716-446655440002": "550e8400-e29b-41d4-a716-446655440003", "990e8400-e29b-41d4-a716-446655440003": "2024-02-20", "990e8400-e29b-41d4-a716-446655440004": "low"}', '550e8400-e29b-41d4-a716-446655440001', NOW(), NOW()),
-- Product Development Items
('aa0e8400-e29b-41d4-a716-446655440004', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', '880e8400-e29b-41d4-a716-446655440003', 'User Authentication System', 0, '{"990e8400-e29b-41d4-a716-446655440005": "development", "990e8400-e29b-41d4-a716-446655440006": "550e8400-e29b-41d4-a716-446655440002", "990e8400-e29b-41d4-a716-446655440007": "8"}', '550e8400-e29b-41d4-a716-446655440001', NOW(), NOW()),
('aa0e8400-e29b-41d4-a716-446655440005', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', '880e8400-e29b-41d4-a716-446655440003', 'Real-time Notifications', 1, '{"990e8400-e29b-41d4-a716-446655440005": "backlog", "990e8400-e29b-41d4-a716-446655440006": "550e8400-e29b-41d4-a716-446655440002", "990e8400-e29b-41d4-a716-446655440007": "5"}', '550e8400-e29b-41d4-a716-446655440001', NOW(), NOW());

-- Insert sample comments
INSERT INTO comments (id, tenant_id, item_id, user_id, content, created_at, updated_at) VALUES
('bb0e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440002', 'Working on the social media assets. Should have the first drafts ready by tomorrow.', NOW(), NOW()),
('bb0e8400-e29b-41d4-a716-446655440002', '660e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440002', '550e8400-e29b-41d4-a716-446655440001', 'Great work on the newsletter design! The client loved the mockups.', NOW(), NOW()),
('bb0e8400-e29b-41d4-a716-446655440003', '660e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440004', '550e8400-e29b-41d4-a716-446655440002', 'Authentication flow is complete. Moving to testing phase.', NOW(), NOW());

-- Insert sample board views
INSERT INTO board_views (id, tenant_id, board_id, user_id, name, type, settings, is_default, created_at, updated_at) VALUES
('cc0e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', NULL, 'Main Table', 'table', '{"show_group_summary": true}', true, NOW(), NOW()),
('cc0e8400-e29b-41d4-a716-446655440002', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', NULL, 'Status Board', 'kanban', '{"group_by_column": "990e8400-e29b-41d4-a716-446655440001"}', false, NOW(), NOW()),
('cc0e8400-e29b-41d4-a716-446655440003', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440002', NULL, 'Development Kanban', 'kanban', '{"group_by_column": "990e8400-e29b-41d4-a716-446655440005"}', true, NOW(), NOW());

-- Insert sample automation
INSERT INTO automations (id, tenant_id, board_id, name, description, is_active, trigger_config, conditions, actions, created_by, created_at, updated_at) VALUES
('dd0e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'Notify on Task Completion', 'Send email notification when a task is marked as done', true, 
'{"type": "column_changed", "column_id": "990e8400-e29b-41d4-a716-446655440001"}', 
'[{"column_id": "990e8400-e29b-41d4-a716-446655440001", "operator": "equals", "value": "done"}]', 
'[{"type": "send_email", "settings": {"email_to": ["assignee"], "email_subject": "Task Completed", "email_body": "Your task has been marked as complete."}}]', 
'550e8400-e29b-41d4-a716-446655440001', NOW(), NOW());

-- Insert sample activity logs
INSERT INTO activity_logs (tenant_id, user_id, board_id, item_id, action, details, created_at, updated_at) VALUES
('660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440001', '770e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440001', 'item_created', '{"item_name": "Social Media Campaign Launch"}', NOW(), NOW()),
('660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440002', '770e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440002', 'item_updated', '{"column": "status", "old_value": "in_progress", "new_value": "done"}', NOW(), NOW()),
('660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440002', '770e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440001', 'comment_added', '{"comment": "Working on the social media assets..."}', NOW(), NOW());

-- Insert sample notifications
INSERT INTO notifications (id, tenant_id, user_id, type, title, body, board_id, item_id, created_at, updated_at) VALUES
('ee0e8400-e29b-41d4-a716-446655440001', '660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440001', 'assignment', 'New Task Assigned', 'You have been assigned to "Social Media Campaign Launch"', '770e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440001', NOW(), NOW()),
('ee0e8400-e29b-41d4-a716-446655440002', '660e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440002', 'comment', 'New Comment', 'Someone commented on your task', '770e8400-e29b-41d4-a716-446655440001', 'aa0e8400-e29b-41d4-a716-446655440002', NOW(), NOW());

-- Create sequences for position fields
SELECT setval('boards_position_seq', (SELECT COALESCE(MAX(position), 0) + 1 FROM boards), false);
SELECT setval('groups_position_seq', (SELECT COALESCE(MAX(position), 0) + 1 FROM groups), false);
SELECT setval('columns_position_seq', (SELECT COALESCE(MAX(position), 0) + 1 FROM columns), false);
SELECT setval('items_position_seq', (SELECT COALESCE(MAX(position), 0) + 1 FROM items), false);

\echo 'Sample data inserted successfully!'
\echo 'Test users created:'
\echo '- admin@example.com / password123 (Owner)'
\echo '- member@example.com / password123 (Member)' 
\echo '- viewer@example.com / password123 (Viewer)'