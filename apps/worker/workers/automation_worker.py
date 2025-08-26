# apps/worker/workers/automation_worker.py
# Background worker for processing automation tasks from RabbitMQ

import asyncio
import json
import time
from datetime import datetime
from typing import Dict, Any, Optional
import pika
import pika.exceptions
from utils.logger import setup_logger

logger = setup_logger(__name__)

class AutomationWorker:
    """Background worker for processing automation tasks"""
    
    def __init__(self, db_manager, rule_engine, action_executor):
        self.db_manager = db_manager
        self.rule_engine = rule_engine
        self.action_executor = action_executor
        
        self.connection = None
        self.channel = None
        self.running = False
        self.start_time = None
        
        # Statistics
        self.stats = {
            "processed_total": 0,
            "processed_success": 0,
            "processed_failed": 0,
            "queue_size": 0,
            "last_processed_at": None
        }
        
        # Configuration
        self.queue_name = "automations"
        self.rabbitmq_url = os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672")
        
    async def start(self):
        """Start the automation worker"""
        try:
            logger.info("Starting automation worker...")
            
            # Connect to RabbitMQ
            await self._connect_rabbitmq()
            
            # Setup queue and consumer
            await self._setup_queue()
            
            self.running = True
            self.start_time = time.time()
            
            # Start consuming messages in background
            asyncio.create_task(self._consume_messages())
            
            logger.info("Automation worker started successfully")
            
        except Exception as e:
            logger.error(f"Failed to start automation worker: {e}")
            raise

    async def stop(self):
        """Stop the automation worker"""
        try:
            logger.info("Stopping automation worker...")
            
            self.running = False
            
            if self.channel and not self.channel.is_closed:
                self.channel.stop_consuming()
                self.channel.close()
            
            if self.connection and not self.connection.is_closed:
                self.connection.close()
            
            logger.info("Automation worker stopped")
            
        except Exception as e:
            logger.error(f"Error stopping automation worker: {e}")

    def is_running(self) -> bool:
        """Check if worker is running"""
        return self.running

    def get_stats(self) -> Dict[str, Any]:
        """Get worker statistics"""
        stats = self.stats.copy()
        
        if self.start_time:
            stats["uptime_seconds"] = time.time() - self.start_time
        
        return stats

    async def _connect_rabbitmq(self):
        """Connect to RabbitMQ"""
        try:
            # Parse connection parameters
            connection_params = pika.URLParameters(self.rabbitmq_url)
            
            # Create connection
            self.connection = pika.BlockingConnection(connection_params)
            self.channel = self.connection.channel()
            
            logger.info("Connected to RabbitMQ")
            
        except Exception as e:
            logger.error(f"Failed to connect to RabbitMQ: {e}")
            raise

    async def _setup_queue(self):
        """Setup RabbitMQ queue and exchanges"""
        try:
            # Declare queue with durability
            self.channel.queue_declare(
                queue=self.queue_name,
                durable=True,
                arguments={
                    'x-message-ttl': 86400000,  # 24 hours
                    'x-max-length': 10000,      # Max 10k messages
                }
            )
            
            # Setup dead letter queue for failed messages
            self.channel.queue_declare(
                queue=f"{self.queue_name}_dlq",
                durable=True
            )
            
            # Set QoS to process one message at a time
            self.channel.basic_qos(prefetch_count=1)
            
            logger.info(f"Queue '{self.queue_name}' setup complete")
            
        except Exception as e:
            logger.error(f"Failed to setup queue: {e}")
            raise

    async def _consume_messages(self):
        """Consume messages from the queue"""
        try:
            def callback(ch, method, properties, body):
                """Message callback handler"""
                try:
                    # Parse message
                    message = json.loads(body.decode('utf-8'))
                    
                    # Process the automation
                    asyncio.create_task(self._process_message(message, method))
                    
                except Exception as e:
                    logger.error(f"Failed to process message: {e}")
                    # Reject message and don't requeue
                    ch.basic_nack(delivery_tag=method.delivery_tag, requeue=False)

            # Start consuming
            self.channel.basic_consume(
                queue=self.queue_name,
                on_message_callback=callback
            )
            
            logger.info(f"Started consuming from queue '{self.queue_name}'")
            
            # Keep consuming while running
            while self.running:
                try:
                    self.connection.process_data_events(time_limit=1.0)
                    await asyncio.sleep(0.1)  # Small sleep to prevent tight loop
                except pika.exceptions.AMQPConnectionError:
                    logger.error("Connection to RabbitMQ lost, attempting to reconnect...")
                    await self._reconnect()
                    break
                    
        except Exception as e:
            logger.error(f"Error in message consumption: {e}")
            self.running = False

    async def _process_message(self, message: Dict[str, Any], method):
        """Process a single automation message"""
        start_time = time.time()
        success = False
        error_message = None
        
        try:
            logger.info(f"Processing automation message: {message.get('automation_id')}")
            
            # Extract message data
            automation_id = message.get("automation_id")
            item_id = message.get("item_id")
            board_id = message.get("board_id")
            tenant_id = message.get("tenant_id")
            user_id = message.get("user_id")
            trigger_data = message.get("trigger_data", {})
            
            # Validate required fields
            if not all([automation_id, item_id, board_id, tenant_id]):
                raise ValueError("Missing required fields in message")
            
            # Get automation rule from database
            automation = await self.db_manager.get_automation(automation_id)
            if not automation:
                raise ValueError(f"Automation {automation_id} not found")
            
            if not automation.get("is_active"):
                logger.info(f"Automation {automation_id} is not active, skipping")
                success = True  # Not an error, just inactive
                return
            
            # Get item data
            item = await self.db_manager.get_item(item_id)
            if not item:
                raise ValueError(f"Item {item_id} not found")
            
            # Process the rule
            result = await self.rule_engine.process_automation(
                automation=automation,
                item=item,
                trigger_data=trigger_data,
                user_id=user_id
            )
            
            if result.get("success"):
                # Execute actions
                actions_result = await self.action_executor.execute_actions(
                    actions=result.get("actions", []),
                    item=item,
                    board_id=board_id,
                    tenant_id=tenant_id,
                    user_id=user_id,
                    automation_id=automation_id
                )
                
                success = actions_result.get("success", False)
                if not success:
                    error_message = actions_result.get("error")
            else:
                error_message = result.get("error", "Rule processing failed")
            
        except Exception as e:
            logger.error(f"Error processing automation message: {e}")
            error_message = str(e)
        
        finally:
            execution_time = (time.time() - start_time) * 1000  # Convert to ms
            
            # Update statistics
            self.stats["processed_total"] += 1
            if success:
                self.stats["processed_success"] += 1
            else:
                self.stats["processed_failed"] += 1
            
            self.stats["last_processed_at"] = datetime.utcnow().isoformat()
            
            # Log execution result to database
            try:
                await self.db_manager.log_automation_execution(
                    automation_id=message.get("automation_id"),
                    item_id=message.get("item_id"),
                    status="success" if success else "failed",
                    error_message=error_message,
                    execution_time_ms=int(execution_time),
                    triggered_by=message.get("user_id")
                )
            except Exception as log_error:
                logger.error(f"Failed to log automation execution: {log_error}")
            
            # Acknowledge or reject message
            if success:
                self.channel.basic_ack(delivery_tag=method.delivery_tag)
                logger.info(f"Successfully processed automation {message.get('automation_id')}")
            else:
                # Check retry count
                retry_count = message.get("retry_count", 0)
                max_retries = 3
                
                if retry_count < max_retries:
                    # Retry the message
                    message["retry_count"] = retry_count + 1
                    await self._requeue_message(message)
                    self.channel.basic_ack(delivery_tag=method.delivery_tag)
                    logger.warning(f"Requeuing automation {message.get('automation_id')} (retry {retry_count + 1})")
                else:
                    # Send to dead letter queue
                    self.channel.basic_nack(delivery_tag=method.delivery_tag, requeue=False)
                    logger.error(f"Failed to process automation {message.get('automation_id')} after {max_retries} retries")

    async def _requeue_message(self, message: Dict[str, Any]):
        """Requeue a message for retry"""
        try:
            # Add delay before retry (exponential backoff)
            retry_count = message.get("retry_count", 0)
            delay = min(2 ** retry_count, 300)  # Max 5 minutes delay
            
            # Schedule message for later processing
            self.channel.basic_publish(
                exchange='',
                routing_key=self.queue_name,
                body=json.dumps(message),
                properties=pika.BasicProperties(
                    delivery_mode=2,  # Make message persistent
                    headers={'x-delay': delay * 1000}  # Delay in milliseconds
                )
            )
        except Exception as e:
            logger.error(f"Failed to requeue message: {e}")

    async def _reconnect(self):
        """Reconnect to RabbitMQ"""
        try:
            logger.info("Attempting to reconnect to RabbitMQ...")
            
            # Close existing connections
            if self.channel and not self.channel.is_closed:
                self.channel.close()
            if self.connection and not self.connection.is_closed:
                self.connection.close()
            
            # Wait before reconnecting
            await asyncio.sleep(5)
            
            # Reconnect
            await self._connect_rabbitmq()
            await self._setup_queue()
            
            logger.info("Successfully reconnected to RabbitMQ")
            
            # Restart consuming
            asyncio.create_task(self._consume_messages())
            
        except Exception as e:
            logger.error(f"Failed to reconnect to RabbitMQ: {e}")
            # Try again in 30 seconds
            await asyncio.sleep(30)
            asyncio.create_task(self._reconnect())

    async def process_automation(self, automation_id: str, item_id: str, 
                               board_id: str, tenant_id: str, user_id: str,
                               trigger_data: Dict[str, Any]):
        """Add automation to processing queue"""
        try:
            message = {
                "automation_id": automation_id,
                "item_id": item_id,
                "board_id": board_id,
                "tenant_id": tenant_id,
                "user_id": user_id,
                "trigger_data": trigger_data,
                "queued_at": datetime.utcnow().isoformat(),
                "retry_count": 0
            }
            
            # Publish to queue
            self.channel.basic_publish(
                exchange='',
                routing_key=self.queue_name,
                body=json.dumps(message),
                properties=pika.BasicProperties(
                    delivery_mode=2,  # Make message persistent
                )
            )
            
            logger.info(f"Queued automation {automation_id} for item {item_id}")
            
        except Exception as e:
            logger.error(f"Failed to queue automation: {e}")
            raise

    async def get_queue_status(self) -> Dict[str, Any]:
        """Get current queue status"""
        try:
            if not self.channel:
                return {"connected": False}
            
            # Get queue info
            method = self.channel.queue_declare(queue=self.queue_name, passive=True)
            message_count = method.method.message_count
            consumer_count = method.method.consumer_count
            
            self.stats["queue_size"] = message_count
            
            return {
                "connected": True,
                "queue_name": self.queue_name,
                "message_count": message_count,
                "consumer_count": consumer_count,
                "last_activity": self.stats.get("last_processed_at")
            }
            
        except Exception as e:
            logger.error(f"Failed to get queue status: {e}")
            return {"connected": False, "error": str(e)}

    async def clear_queue(self) -> int:
        """Clear all messages from queue (development only)"""
        try:
            if not self.channel:
                return 0
            
            method = self.channel.queue_purge(queue=self.queue_name)
            cleared_count = method.method.message_count
            
            logger.info(f"Cleared {cleared_count} messages from queue")
            return cleared_count
            
        except Exception as e:
            logger.error(f"Failed to clear queue: {e}")
            return 0

import os