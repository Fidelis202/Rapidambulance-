import React from 'react';
import type { PortalKey } from '../lib/rbac.ts';
import { PortalLayout } from './navigation/PortalLayout.tsx';

export interface SidebarNavItem {
  id: string;
  path?: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface DashboardShellProps {
  portalId: Exclude<PortalKey, 'public'>;
  portalLabel: string;
  pageTitle: string;
  pageSubtitle?: string;
  detailLabel?: string;
  navItems: SidebarNavItem[];
  activeNavId: string;
  onSelectNav: (id: string, path?: string) => void;
  onNavigate: (path: string) => void;
  headerAction?: React.ReactNode;
  sidebarFooterNote?: React.ReactNode;
  badges?: Record<string, number | undefined>;
  notificationCount?: number;
  showBackButton?: boolean;
  showSearch?: boolean;
  children: React.ReactNode;
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  portalId,
  portalLabel,
  pageTitle,
  pageSubtitle,
  detailLabel,
  navItems,
  onSelectNav,
  onNavigate,
  headerAction,
  sidebarFooterNote,
  badges: extraBadges,
  notificationCount,
  showBackButton = true,
  showSearch = true,
  children,
}) => {
  const mergedBadges: Record<string, number | undefined> = { ...extraBadges };
  for (const item of navItems) {
    if (typeof item.badge === 'number') {
      mergedBadges[item.id] = item.badge;
    }
  }

  return (
    <PortalLayout
      portalId={portalId}
      portalLabel={portalLabel}
      pageTitle={pageTitle}
      pageSubtitle={pageSubtitle}
      detailLabel={detailLabel}
      badges={mergedBadges}
      notificationCount={notificationCount}
      showBackButton={showBackButton}
      showSearch={showSearch}
      headerAction={headerAction}
      sidebarFooterNote={sidebarFooterNote}
      onSelectNav={(item) => onSelectNav(item.id, item.path)}
    >
      {children}
    </PortalLayout>
  );
};
