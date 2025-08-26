# apps/worker/main.py
# FastAPI automation worker server with rule engine and background tasks

import asyncio
import logging
import os
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Dict, List, Any, Optional

from workers.automation_worker import AutomationWorker
from rules.engine import RuleEngine
from actions.executor import ActionExecutor
from utils.database import DatabaseManager
from utils.logger import setup_logger

# Setup logging
logger = setup_logger(__name__)

# Global instances
automation_worker: Optional[AutomationWorker] = None
rule_engine: Optional[RuleEngine] = None
action_executor: Optional[ActionExecutor] = None
db_manager: Optional[DatabaseManager] = None

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan manager for startup and cleanup"""
    global automation_worker, rule_engine, action_executor, db_manager
    
    try:
        logger.info("Starting automation worker services...")
        
        # Initialize database
        db_manager = DatabaseManager()
        await db_manager.connect()
        
        # Initialize components
        rule_engine = RuleEngine(db_manager)
        action_executor = ActionExecutor(db_manager)
        automation_worker = AutomationWorker(db_manager, rule_engine, action_executor)
        
        # Start background worker
        await automation_worker.start()
        
        logger.info("Automation worker started successfully")
        
        yield
        
    except Exception as e:
        logger.error(f"Failed to start automation worker: {e}")
        raise
    finally:
        # Cleanup
        if automation_worker:
            await automation_worker.stop()
        if db_manager:
            await db_manager.disconnect()
        logger.info("Automation worker stopped")

# Create FastAPI app
app = FastAPI(
    title="CRM Platform - Automation Worker",
    description="Background worker for processing automations and rules",
    version="1.0.0",
    lifespan=lifespan
)

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:3001",
        os.getenv("WEB_URL", "http://localhost:3000"),
        os.getenv("API_URL", "http://localhost:3001"),
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Request/Response models
class RuleTestRequest(BaseModel):
    """Request model for testing automation rules"""
    rule: Dict[str, Any]
    item_id: str
    board_id: str
    tenant_id: str
    user_id: str
    previous_values: Optional[Dict[str, Any]] = None
    new_values: Optional[Dict[str, Any]] = None

class RuleTestResponse(BaseModel):
    """Response model for rule testing"""
    success: bool
    executed_actions: List[Dict[str, Any]]
    errors: List[str]
    execution_time_ms: float
    details: Optional[Dict[str, Any]] = None

class AutomationTriggerRequest(BaseModel):
    """Request model for triggering automation"""
    automation_id: str
    item_id: str
    board_id: str
    tenant_id: str
    user_id: str
    trigger_data: Dict[str, Any]

class WorkerStatsResponse(BaseModel):
    """Response model for worker statistics"""
    status: str
    queue_size: int
    processed_total: int
    processed_success: int
    processed_failed: int
    uptime_seconds: float
    last_processed_at: Optional[str]

@app.get("/")
async def root():
    """Root endpoint - health check"""
    return {
        "service": "CRM Platform Automation Worker",
        "status": "running",
        "version": "1.0.0"
    }

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    try:
        # Check database connection
        if not db_manager or not await db_manager.is_healthy():
            raise HTTPException(status_code=503, detail="Database connection failed")
        
        # Check worker status
        if not automation_worker or not automation_worker.is_running():
            raise HTTPException(status_code=503, detail="Automation worker not running")
        
        return {
            "status": "healthy",
            "database": "connected",
            "worker": "running",
            "timestamp": asyncio.get_event_loop().time()
        }
    except Exception as e:
        logger.error(f"Health check failed: {e}")
        raise HTTPException(status_code=503, detail=str(e))

@app.post("/automations/test", response_model=RuleTestResponse)
async def test_rule(request: RuleTestRequest):
    """Test an automation rule without executing it"""
    try:
        if not rule_engine:
            raise HTTPException(status_code=503, detail="Rule engine not initialized")
        
        logger.info(f"Testing rule for item {request.item_id}")
        
        # Parse and validate rule
        start_time = asyncio.get_event_loop().time()
        
        result = await rule_engine.test_rule(
            rule=request.rule,
            item_id=request.item_id,
            board_id=request.board_id,
            tenant_id=request.tenant_id,
            user_id=request.user_id,
            previous_values=request.previous_values or {},
            new_values=request.new_values or {}
        )
        
        execution_time = (asyncio.get_event_loop().time() - start_time) * 1000
        
        return RuleTestResponse(
            success=result["success"],
            executed_actions=result.get("actions", []),
            errors=result.get("errors", []),
            execution_time_ms=execution_time,
            details=result.get("details")
        )
        
    except Exception as e:
        logger.error(f"Rule test failed: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/automations/trigger")
async def trigger_automation(request: AutomationTriggerRequest, background_tasks: BackgroundTasks):
    """Trigger a specific automation"""
    try:
        if not automation_worker:
            raise HTTPException(status_code=503, detail="Automation worker not initialized")
        
        logger.info(f"Triggering automation {request.automation_id} for item {request.item_id}")
        
        # Queue automation for processing
        background_tasks.add_task(
            automation_worker.process_automation,
            automation_id=request.automation_id,
            item_id=request.item_id,
            board_id=request.board_id,
            tenant_id=request.tenant_id,
            user_id=request.user_id,
            trigger_data=request.trigger_data
        )
        
        return {
            "success": True,
            "message": "Automation queued for processing",
            "automation_id": request.automation_id,
            "item_id": request.item_id
        }
        
    except Exception as e:
        logger.error(f"Automation trigger failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/automations/stats", response_model=WorkerStatsResponse)
async def get_worker_stats():
    """Get worker statistics and status"""
    try:
        if not automation_worker:
            raise HTTPException(status_code=503, detail="Automation worker not initialized")
        
        stats = automation_worker.get_stats()
        
        return WorkerStatsResponse(
            status="running" if automation_worker.is_running() else "stopped",
            queue_size=stats.get("queue_size", 0),
            processed_total=stats.get("processed_total", 0),
            processed_success=stats.get("processed_success", 0),
            processed_failed=stats.get("processed_failed", 0),
            uptime_seconds=stats.get("uptime_seconds", 0),
            last_processed_at=stats.get("last_processed_at")
        )
        
    except Exception as e:
        logger.error(f"Failed to get worker stats: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/rules/validate")
async def validate_rule(rule: Dict[str, Any]):
    """Validate automation rule syntax"""
    try:
        if not rule_engine:
            raise HTTPException(status_code=503, detail="Rule engine not initialized")
        
        validation_result = await rule_engine.validate_rule(rule)
        
        return {
            "valid": validation_result["valid"],
            "errors": validation_result.get("errors", []),
            "warnings": validation_result.get("warnings", [])
        }
        
    except Exception as e:
        logger.error(f"Rule validation failed: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/queue/status")
async def get_queue_status():
    """Get message queue status"""
    try:
        if not automation_worker:
            raise HTTPException(status_code=503, detail="Automation worker not initialized")
        
        queue_status = await automation_worker.get_queue_status()
        
        return {
            "connected": queue_status.get("connected", False),
            "queue_name": queue_status.get("queue_name", "automations"),
            "message_count": queue_status.get("message_count", 0),
            "consumer_count": queue_status.get("consumer_count", 0),
            "last_activity": queue_status.get("last_activity")
        }
        
    except Exception as e:
        logger.error(f"Failed to get queue status: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/queue/clear")
async def clear_queue():
    """Clear all messages from the automation queue (development only)"""
    try:
        if os.getenv("NODE_ENV") != "development":
            raise HTTPException(status_code=403, detail="Only available in development mode")
        
        if not automation_worker:
            raise HTTPException(status_code=503, detail="Automation worker not initialized")
        
        cleared_count = await automation_worker.clear_queue()
        
        return {
            "success": True,
            "message": f"Cleared {cleared_count} messages from queue"
        }
        
    except Exception as e:
        logger.error(f"Failed to clear queue: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/logs/{automation_id}")
async def get_automation_logs(automation_id: str, limit: int = 50):
    """Get execution logs for a specific automation"""
    try:
        if not db_manager:
            raise HTTPException(status_code=503, detail="Database not initialized")
        
        logs = await db_manager.get_automation_logs(automation_id, limit)
        
        return {
            "automation_id": automation_id,
            "logs": logs,
            "total": len(logs)
        }
        
    except Exception as e:
        logger.error(f"Failed to get automation logs: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# Error handlers
@app.exception_handler(HTTPException)
async def http_exception_handler(request, exc):
    logger.error(f"HTTP Exception: {exc.status_code} - {exc.detail}")
    return {
        "success": False,
        "error": exc.detail,
        "status_code": exc.status_code
    }

@app.exception_handler(Exception)
async def general_exception_handler(request, exc):
    logger.error(f"Unhandled exception: {str(exc)}", exc_info=True)
    return {
        "success": False,
        "error": "Internal server error",
        "status_code": 500
    }

# Run server
if __name__ == "__main__":
    # Development server
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", 8000)),
        reload=os.getenv("NODE_ENV") == "development",
        log_level="info"
    )