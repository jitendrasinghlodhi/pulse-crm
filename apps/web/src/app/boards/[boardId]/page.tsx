// apps/web/src/app/boards/[boardId]/page.tsx
// Individual board page with table, kanban, and calendar views

'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { BoardView } from '@/components/boards/BoardView';
import { BoardHeader } from '@/components/boards/BoardHeader';
import { ItemPanel } from '@/components/boards/ItemPanel';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { useSocket } from '@/components/realtime/SocketProvider';
import { apiClient } from '@/lib/api';

export default function BoardPage() {
  const params = useParams();
  const boardId = params.boardId as string;
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [viewType, setViewType] = useState<'table' | 'kanban' | 'calendar'>('table');
  const { socket, joinBoard, leaveBoard } = useSocket();

  // Fetch board data
  const {
    data: boardData,
    isLoading,
    error,
    refetch
  } = useQuery({
    queryKey: ['board', boardId],
    queryFn: () => apiClient.get(`/boards/${boardId}`),
    enabled: !!boardId,
    retry: 2,
  });

  // Join board room on mount
  useEffect(() => {
    if (boardId && socket) {
      joinBoard(boardId);
      
      return () => {
        leaveBoard(boardId);
      };
    }
  }, [boardId, socket, joinBoard, leaveBoard]);

  // Handle real-time updates
  useEffect(() => {
    if (!socket) return;

    const handleItemUpdated = (data: any) => {
      if (data.boardId === boardId) {
        // Refetch board data to get latest changes
        refetch();
        
        // Show notification for other users' changes
        if (data.updatedBy?.userId !== socket.auth?.userId) {
          toast.success(`${data.updatedBy?.name} updated an item`);
        }
      }
    };

    const handleItemCreated = (data: any) => {
      if (data.boardId === boardId) {
        refetch();
        
        if (data.item?.createdBy?.userId !== socket.auth?.userId) {
          toast.success(`${data.item.createdBy.name} added a new item`);
        }
      }
    };

    const handleItemDeleted = (data: any) => {
      if (data.boardId === boardId) {
        refetch();
        
        // Close item panel if deleted item was selected
        if (selectedItemId === data.itemId) {
          setSelectedItemId(null);
        }
        
        if (data.deletedBy?.userId !== socket.auth?.userId) {
          toast.success(`${data.deletedBy.name} deleted "${data.itemName}"`);
        }
      }
    };

    const handleItemMoved = (data: any) => {
      if (data.boardId === boardId) {
        refetch();
      }
    };

    const handleUserJoined = (data: any) => {
      if (data.boardId === boardId) {
        toast.success(`${data.user.name} joined the board`, {
          duration: 2000,
        });
      }
    };

    const handleUserLeft = (data: any) => {
      if (data.boardId === boardId) {
        toast(`${data.user.name} left the board`, {
          duration: 2000,
          icon: '👋',
        });
      }
    };

    // Socket event listeners
    socket.on('item-updated', handleItemUpdated);
    socket.on('item-created', handleItemCreated);
    socket.on('item-deleted', handleItemDeleted);
    socket.on('item-moved', handleItemMoved);
    socket.on('user-joined', handleUserJoined);
    socket.on('user-left', handleUserLeft);

    return () => {
      socket.off('item-updated', handleItemUpdated);
      socket.off('item-created', handleItemCreated);
      socket.off('item-deleted', handleItemDeleted);
      socket.off('item-moved', handleItemMoved);
      socket.off('user-joined', handleUserJoined);
      socket.off('user-left', handleUserLeft);
    };
  }, [socket, boardId, refetch, selectedItemId]);

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-96">
          <LoadingSpinner size="lg" />
          <span className="ml-3 text-secondary-600">Loading board...</span>
        </div>
      </DashboardLayout>
    );
  }

  if (error || !boardData?.success) {
    return (
      <DashboardLayout>
        <ErrorMessage
          title="Board not found"
          message="The board you're looking for doesn't exist or you don't have permission to view it."
          action={{
            label: "Go to Dashboard",
            href: "/"
          }}
        />
      </DashboardLayout>
    );
  }

  const board = boardData.data;

  return (
    <DashboardLayout>
      <div className="h-full flex flex-col">
        {/* Board header */}
        <BoardHeader
          board={board}
          viewType={viewType}
          onViewTypeChange={setViewType}
          onRefresh={refetch}
        />

        {/* Board content */}
        <div className="flex-1 flex relative">
          {/* Main board view */}
          <motion.div
            className="flex-1 overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
          >
            <BoardView
              board={board}
              viewType={viewType}
              selectedItemId={selectedItemId}
              onItemSelect={setSelectedItemId}
              onItemUpdate={refetch}
            />
          </motion.div>

          {/* Item detail panel */}
          <ItemPanel
            itemId={selectedItemId}
            boardId={boardId}
            isOpen={!!selectedItemId}
            onClose={() => setSelectedItemId(null)}
            onItemUpdate={refetch}
          />
        </div>
      </div>
    </DashboardLayout>
  );
}