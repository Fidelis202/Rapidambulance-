import React from 'react';
import { Bell, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { useNavigation } from '../../context/NavigationContext.tsx';
import { PWAInstallButton } from '../../hooks/usePWA.ts';
import { PORTAL_META, type BreadcrumbSegment } from '../../lib/navigation.ts';
import type { PortalKey } from '../../lib/rbac.ts';
import { BackButton } from './BackButton.tsx';
import { Breadcrumbs } from './Breadcrumbs.tsx';
import { UserProfileMenu } from './UserProfileMenu.tsx';

interface AppHeaderProps {
  portalId: Exclude<PortalKey, 'public'>;
  pageTitle: string;
  pageSubtitle?: string;
  breadcrumbs: BreadcrumbSegment[];
  notificationCount?: number;
  showBackButton?: boolean;
  showSearch?: boolean;
  headerAction?: React.ReactNode;
  onNavigate: (path: string) => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  portalId,
  pageTitle,
  pageSubtitle,
  breadcrumbs,
  notificationCount = 0,
  showBackButton = true,
  showSearch = true,
  headerAction,
  onNavigate,
}) => {
  const {
    sidebarCollapsed,
    toggleSidebarCollapsed,
    setMobileMenuOpen,
    canGoBack,
    portalSearchQuery,
    setPortalSearchQuery,
  } = useNavigation();

  const meta = PORTAL_META[portalId];

  return (
    <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-7 py-2.5 flex items-center justify-between gap-3">
      {/* Left: Hamburger / Collapse + Back Button + Breadcrumbs & Title */}
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="lg:hidden p-2 rounded-xl border border-slate-200 text-[#24123B] hover:bg-[#F4F0FA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7025C8] cursor-pointer shrink-0"
          aria-label="Open navigation menu"
        >
          <Menu className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={toggleSidebarCollapsed}
          title={sidebarCollapsed ? 'Expand navigation sidebar' : 'Collapse navigation sidebar'}
          aria-label={sidebarCollapsed ? 'Expand navigation sidebar' : 'Collapse navigation sidebar'}
          className="hidden lg:inline-flex p-2 rounded-xl border border-slate-200 text-slate-600 hover:text-[#7025C8] hover:bg-[#F4F0FA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7025C8] cursor-pointer shrink-0"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
          )}
        </button>

        {showBackButton && canGoBack && (
          <BackButton fallbackPath={meta.dashboardPath} />
        )}

        <div className="min-w-0 flex-1 space-y-0.5 text-left">
          <Breadcrumbs segments={breadcrumbs} onNavigate={onNavigate} />
          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-sm sm:text-base font-display font-bold text-[#24123B] truncate leading-tight">
              {pageTitle}
            </h1>
            {pageSubtitle && (
              <p className="hidden xl:block text-xs text-slate-500 truncate leading-tight">
                · {pageSubtitle}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Right: Scoped Search + Action + Notifications + Profile Menu */}
      <div className="flex items-center gap-2 shrink-0">
        {showSearch && meta.searchPlaceholder && (
          <div className="hidden md:flex items-center relative w-52 xl:w-64">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={portalSearchQuery}
              onChange={(e) => setPortalSearchQuery(e.target.value)}
              placeholder={meta.searchPlaceholder}
              aria-label={meta.searchPlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-[#F5F6F8] focus:bg-white focus:border-[#7025C8] focus:outline-none pl-8 pr-7 py-1.5 text-xs text-[#24123B] placeholder:text-slate-400"
            />
            {portalSearchQuery && (
              <button
                type="button"
                onClick={() => setPortalSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {headerAction}

        <button
          type="button"
          onClick={() => onNavigate(meta.notificationsPath)}
          title="Portal Notifications"
          aria-label={`Notifications (${notificationCount} active)`}
          className="relative p-2 rounded-xl border border-slate-200 bg-white text-[#24123B] hover:bg-[#F4F0FA] hover:text-[#7025C8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7025C8] cursor-pointer shrink-0"
        >
          <Bell className="w-4 h-4" aria-hidden="true" />
          {notificationCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#E53935] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {notificationCount > 99 ? '99+' : notificationCount}
            </span>
          )}
        </button>

        <PWAInstallButton variant="light" />

        <UserProfileMenu portalId={portalId} onNavigate={onNavigate} />
      </div>
    </header>
  );
};
