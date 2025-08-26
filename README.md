# CRM Platform - Professional Project Management

A fully-featured, production-ready CRM platform similar to Monday.com with real-time collaboration, automations, and file management.

## 🚀 Quick Start

### Prerequisites
- Node.js 18+ and npm
- Python 3.9+
- Docker and Docker Compose
- Git

### Installation

1. **Clone and Setup**
```bash
git clone <your-repo-url>
cd crm-platform

# Install all dependencies
npm run install:all
```

2. **Start Infrastructure**
```bash
# Start database and services
npm run db:start

# Wait for services to be ready (about 30 seconds)
# Setup database schema and sample data
npm run db:setup
```

3. **Start Development Servers**
```bash
# Start all services (web, api, worker)
npm run dev

# Or start individually:
npm run dev:web     # Frontend at http://localhost:3000
npm run dev:api     # Backend at http://localhost:3001  
npm run dev:worker  # Python worker at http://localhost:8000
```

## 🏗️ Architecture

### Applications
- **apps/web** - Next.js 14 frontend with TypeScript, Tailwind CSS
- **apps/api** - Node.js Express backend with PostgreSQL
- **apps/worker** - Python FastAPI automation worker

### Shared Packages
- **packages/types** - Shared TypeScript interfaces
- **packages/utils** - Common utilities and validation

### Infrastructure Services
- **PostgreSQL** - Main database (port 5432)
- **Redis** - Caching and sessions (port 6379)
- **MinIO** - S3-compatible file storage (ports 9000/9001)
- **RabbitMQ** - Message queue (ports 5672/15672)
- **Mailhog** - Email testing (ports 1025/8025)

## 🔧 Development

### Available Scripts
```bash
npm run dev          # Start all development servers
npm run build        # Build all applications
npm run test         # Run all tests
npm run db:setup     # Setup database with sample data
npm run clean        # Clean all build artifacts
```

### Database Management
```bash
npm run db:migrate   # Run database migrations
npm run db:seed      # Add sample data
```

### Access URLs
- **Frontend**: http://localhost:3000
- **Backend API**: http://localhost:3001
- **MinIO Console**: http://localhost:9001 (minioadmin/minioadmin123)
- **RabbitMQ Management**: http://localhost:15672 (guest/guest)
- **Mailhog Interface**: http://localhost:8025

## 📊 Features

### Core CRM Features
- ✅ **Workspaces & Teams** - Multi-tenant architecture
- ✅ **Boards & Items** - Kanban-style project management
- ✅ **Custom Columns** - Status, text, people, dates, files, etc.
- ✅ **Multiple Views** - Table, Kanban, Calendar views
- ✅ **Real-time Collaboration** - Live updates via WebSocket
- ✅ **File Management** - Upload, preview, and organize files
- ✅ **Comments & Activity** - Team communication and audit trail

### Advanced Features
- ✅ **Automations** - WHEN/IF/THEN rule engine
- ✅ **Search & Filters** - Full-text search across all content
- ✅ **Role-based Access** - Owner/Admin/Member/Viewer permissions
- ✅ **Email Notifications** - Automated email alerts
- ✅ **Activity Logging** - Complete audit trail
- ✅ **API Integration** - RESTful API for integrations

### Technical Features
- ✅ **Authentication** - JWT-based auth with refresh tokens
- ✅ **Rate Limiting** - API protection and abuse prevention
- ✅ **File Storage** - S3-compatible storage with MinIO
- ✅ **Background Jobs** - Python worker for automations
- ✅ **Caching** - Redis caching for performance
- ✅ **Docker Support** - Full containerization

## 🔐 Sample Users

After running `npm run db:setup`, these test users are available:

- **Admin**: admin@example.com / password123
- **Member**: member@example.com / password123
- **Viewer**: viewer@example.com / password123

## 🧪 Testing

### Demo Workflow
1. Login with admin@example.com
2. Create a new board
3. Add columns (Status, Assignee, Due Date)
4. Create items and assign them
5. Open same board in another browser - see real-time updates
6. Set up automation rule (e.g., "When Status = Done, send email")
7. Test automation by changing item status

### API Testing
```bash
# Health check
curl http://localhost:3001/health

# Login
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123"}'
```

## 📁 Project Structure
```
crm-platform/
├── apps/
│   ├── web/           # Next.js frontend
│   ├── api/           # Node.js backend  
│   └── worker/        # Python automations
├── packages/
│   ├── types/         # Shared TypeScript types
│   └── utils/         # Common utilities
├── database/          # SQL schema and migrations
└── docs/              # Additional documentation
```

## 🚢 Production Deployment

See `docs/DEPLOY.md` for production deployment instructions.

## 📝 License

MIT License - see LICENSE file for details.

---

**Need Help?** Check the documentation in the `docs/` folder or create an issue.