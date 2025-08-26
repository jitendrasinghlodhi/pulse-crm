// apps/web/src/app/page.tsx
// Main dashboard page with boards overview and recent activity

import React from 'react';
import { Metadata } from 'next';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { BoardGrid } from '@/components/dashboard/BoardGrid';
import { RecentActivity } from '@/components/dashboard/RecentActivity';
import { QuickStats } from '@/components/dashboard/QuickStats';
import { CreateBoardButton } from '@/components/boards/CreateBoardButton';
import { SearchCommand } from '@/components/search/SearchCommand';

export const metadata: Metadata = {
  title: 'Dashboard',
  description: 'Overview of your boards, projects, and recent activity',
};

export default function HomePage() {
  return (
    <DashboardLayout>
      {/* Page header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-secondary-900">
            Dashboard
          </h1>
          <p className="text-secondary-600 mt-1">
            Welcome back! Here's an overview of your projects and activity.
          </p>
        </div>
        
        <div className="flex items-center gap-3">
          <SearchCommand />
          <CreateBoardButton />
        </div>
      </div>

      {/* Quick stats */}
      <QuickStats className="mb-8" />

      {/* Main content grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Boards section */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-secondary-900">
              Your Boards
            </h2>
          </div>
          <BoardGrid />
        </div>

        {/* Recent activity sidebar */}
        <div className="lg:col-span-1">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-secondary-900">
              Recent Activity
            </h2>
          </div>
          <RecentActivity />
        </div>
      </div>
    </DashboardLayout>
  );
}