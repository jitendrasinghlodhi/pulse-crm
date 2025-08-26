# apps/worker/utils/logger.py
# Structured logging configuration for Python automation worker

import logging
import sys
import os
from datetime import datetime
import structlog
from structlog.stdlib import LoggerFactory, add_log_level
import colorama

# Initialize colorama for Windows compatibility
colorama.init()

def setup_logger(name: str) -> structlog.stdlib.BoundLogger:
    """Setup structured logger with consistent formatting"""
    
    # Configure structlog
    structlog.configure(
        processors=[
            structlog.stdlib.filter_by_level,
            structlog.stdlib.add_logger_name,
            structlog.stdlib.add_log_level,
            structlog.stdlib.PositionalArgumentsFormatter(),
            structlog.processors.TimeStamper(fmt="ISO"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.UnicodeDecoder(),
            # Use console renderer for development, JSON for production
            structlog.dev.ConsoleRenderer(colors=True) 
            if os.getenv("NODE_ENV") == "development" 
            else structlog.processors.JSONRenderer()
        ],
        context_class=dict,
        logger_factory=LoggerFactory(),
        wrapper_class=structlog.stdlib.BoundLogger,
        cache_logger_on_first_use=True,
    )
    
    # Configure standard library logging
    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=get_log_level(),
    )
    
    # Get structured logger
    logger = structlog.get_logger(name)
    
    return logger

def get_log_level() -> int:
    """Get log level from environment"""
    level_name = os.getenv("LOG_LEVEL", "INFO").upper()
    return getattr(logging, level_name, logging.INFO)

# Custom log formatter for development
class ColoredFormatter(logging.Formatter):
    """Colored log formatter for better readability"""
    
    COLORS = {
        'DEBUG': colorama.Fore.CYAN,
        'INFO': colorama.Fore.GREEN,
        'WARNING': colorama.Fore.YELLOW,
        'ERROR': colorama.Fore.RED,
        'CRITICAL': colorama.Fore.MAGENTA,
    }
    
    def format(self, record):
        # Add color to level name
        if record.levelname in self.COLORS:
            record.levelname = f"{self.COLORS[record.levelname]}{record.levelname}{colorama.Style.RESET_ALL}"
        
        return super().format(record)

# Performance logger for tracking automation execution
class PerformanceLogger:
    """Logger for tracking automation performance metrics"""
    
    def __init__(self, logger: structlog.stdlib.BoundLogger):
        self.logger = logger
        self.start_time = None
        self.context = {}
    
    def start(self, automation_id: str, item_id: str, **context):
        """Start performance tracking"""
        self.start_time = datetime.now()
        self.context = {
            'automation_id': automation_id,
            'item_id': item_id,
            **context
        }
        
        self.logger.info(
            "Automation execution started",
            **self.context,
            start_time=self.start_time.isoformat()
        )
    
    def end(self, success: bool = True, error: str = None, **additional_context):
        """End performance tracking"""
        if not self.start_time:
            return
        
        end_time = datetime.now()
        duration_ms = (end_time - self.start_time).total_seconds() * 1000
        
        log_context = {
            **self.context,
            **additional_context,
            'success': success,
            'duration_ms': round(duration_ms, 2),
            'end_time': end_time.isoformat()
        }
        
        if error:
            log_context['error'] = error
        
        if success:
            self.logger.info("Automation execution completed", **log_context)
        else:
            self.logger.error("Automation execution failed", **log_context)
    
    def checkpoint(self, message: str, **context):
        """Log a checkpoint during execution"""
        if not self.start_time:
            return
        
        checkpoint_time = datetime.now()
        elapsed_ms = (checkpoint_time - self.start_time).total_seconds() * 1000
        
        self.logger.debug(
            message,
            **self.context,
            **context,
            elapsed_ms=round(elapsed_ms, 2),
            checkpoint_time=checkpoint_time.isoformat()
        )

# Error logger with context
class ErrorLogger:
    """Enhanced error logging with context"""
    
    def __init__(self, logger: structlog.stdlib.BoundLogger):
        self.logger = logger
    
    def log_automation_error(self, automation_id: str, item_id: str, error: Exception, 
                           context: dict = None):
        """Log automation execution error with full context"""
        error_context = {
            'automation_id': automation_id,
            'item_id': item_id,
            'error_type': type(error).__name__,
            'error_message': str(error),
        }
        
        if context:
            error_context.update(context)
        
        self.logger.error(
            "Automation execution error",
            **error_context,
            exc_info=True
        )
    
    def log_database_error(self, operation: str, error: Exception, context: dict = None):
        """Log database operation error"""
        error_context = {
            'operation': operation,
            'error_type': type(error).__name__,
            'error_message': str(error),
        }
        
        if context:
            error_context.update(context)
        
        self.logger.error(
            "Database operation error",
            **error_context,
            exc_info=True
        )
    
    def log_validation_error(self, validation_type: str, errors: list, context: dict = None):
        """Log validation errors"""
        error_context = {
            'validation_type': validation_type,
            'error_count': len(errors),
            'errors': errors,
        }
        
        if context:
            error_context.update(context)
        
        self.logger.warning(
            "Validation errors found",
            **error_context
        )

# Audit logger for compliance
class AuditLogger:
    """Audit logger for compliance and security tracking"""
    
    def __init__(self, logger: structlog.stdlib.BoundLogger):
        self.logger = logger
    
    def log_automation_execution(self, automation_id: str, item_id: str, user_id: str,
                               actions: list, success: bool):
        """Log automation execution for audit purposes"""
        self.logger.info(
            "Automation executed",
            event_type="automation_execution",
            automation_id=automation_id,
            item_id=item_id,
            user_id=user_id,
            action_count=len(actions),
            action_types=[action.get('type') for action in actions],
            success=success,
            timestamp=datetime.utcnow().isoformat()
        )
    
    def log_rule_test(self, rule_id: str, user_id: str, test_result: dict):
        """Log rule testing for audit"""
        self.logger.info(
            "Rule tested",
            event_type="rule_test",
            rule_id=rule_id,
            user_id=user_id,
            test_success=test_result.get('success', False),
            timestamp=datetime.utcnow().isoformat()
        )
    
    def log_data_access(self, user_id: str, resource_type: str, resource_id: str, 
                       operation: str):
        """Log data access for security audit"""
        self.logger.info(
            "Data accessed",
            event_type="data_access",
            user_id=user_id,
            resource_type=resource_type,
            resource_id=resource_id,
            operation=operation,
            timestamp=datetime.utcnow().isoformat()
        )

# Utility functions
def create_performance_logger(base_logger: structlog.stdlib.BoundLogger) -> PerformanceLogger:
    """Create a performance logger instance"""
    return PerformanceLogger(base_logger)

def create_error_logger(base_logger: structlog.stdlib.BoundLogger) -> ErrorLogger:
    """Create an error logger instance"""
    return ErrorLogger(base_logger)

def create_audit_logger(base_logger: structlog.stdlib.BoundLogger) -> AuditLogger:
    """Create an audit logger instance"""
    return AuditLogger(base_logger)