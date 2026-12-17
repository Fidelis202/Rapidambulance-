import React from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useNavigation } from '../../context/NavigationContext.tsx';
import {
  buildBreadcrumbs,
  findMatchingNavItem,
  getAuthorizedNavItems,
  PORTAL_META,
  type PortalNavItem,
} from '../../lib/navigation.ts';
import type { PortalKey } from '../../lib/rbac.ts';
import { AppHeader } from './AppHeader.tsx';
import { AppSidebar } from './AppSidebar.tsx';
import { MobileNavigation } from './MobileNavigation.tsx';

interface PortalLayoutProps {
  portalId: Exclude<PortalKey, 'public'>;
  portalLabel?: string;
  pageTitle: string;
  pageSubtitle?: string;
  detailLabel?: string;
  badges?: Record<string, number | undefined>;
  notificationCount?: number;
  showBackButton?: boolean;
  showSearch?: boolean;
  headerAction?: React.ReactNode;
  sidebarFooterNote?: React.ReactNode;
  onSelectNav?: (item: PortalNavItem) => void;
  children: React.ReactNode;
}

export const PortalLayout: React.FC<PortalLayoutProps> = ({
  portalId,
  portalLabel,
  pageTitle,
  pageSubtitle,
  detailLabel,
  badges = {},
  notificationCount,
  showBackButton = true,
  showSearch = true,
  headerAction,
  sidebarFooterNote,
  onSelectNav,
  children,
}) => {
  const { user } = useAuth();
  const {
    pathname,
    navigate,
    sidebarCollapsed,
    pendingTransition,
    guardMessage,
    confirmPendingTransition,
    cancelPendingTransition,
  } = useNavigation();

  const meta = PORTAL_META[portalId];
  const resolvedPortalLabel = portalLabel || meta.portalLabel;
  const authorizedItems = getAuthorizedNavItems(
    portalId,
    user?.role,
    user?.permissions ?? [],
  );

  const { activeItem, unauthorizedRoute } = findMatchingNavItem(
    portalId,
    pathname,
    authorizedItems,
  );

  const activePath = activeItem?.path ?? meta.dashboardPath;
  const breadcrumbs = buildBreadcrumbs(portalId, authorizedItems, activeItem, detailLabel);

  const handleSelectNav = (item: PortalNavItem) => {
    if (item.unavailableReason) return;
    if (onSelectNav) {
      onSelectNav(item);
    } else {
      navigate(item.path);
    }
  };

  const derivedNotifCount =
    typeof notificationCount === 'number'
      ? notificationCount
      : badges['notifications'] ?? badges['requests'] ?? badges['referrals'] ?? badges['assignments'] ?? 0;

  return (
    <div className="min-h-screen flex bg-[#F5F6F8] text-[#24123B]">
      <AppSidebar
        portalId={portalId}
        portalLabel={resolvedPortalLabel}
        navItems={authorizedItems}
        activePath={activePath}
        badges={badges}
        onSelectNav={handleSelectNav}
        onNavigate={navigate}
        sidebarFooterNote={sidebarFooterNote}
      />

      <MobileNavigation
        portalId={portalId}
        portalLabel={resolvedPortalLabel}
        navItems={authorizedItems}
        activePath={activePath}
        badges={badges}
        onSelectNav={handleSelectNav}
        onNavigate={navigate}
        sidebarFooterNote={sidebarFooterNote}
      />

      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'
        }`}
      >
        <AppHeader
          portalId={portalId}
          pageTitle={activeItem?.label && activeItem.path !== meta.dashboardPath ? `${activeItem.label}` : pageTitle}
          pageSubtitle={pageSubtitle}
          breadcrumbs={breadcrumbs}
          notificationCount={derivedNotifCount}
          showBackButton={showBackButton}
          showSearch={showSearch}
          headerAction={headerAction}
          onNavigate={navigate}
        />

        <main
          className={`flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full ${
            portalId === 'patient' || portalId === 'dispatch' ? 'pb-20 lg:pb-7' : ''
          }`}
        >
          {unauthorizedRoute ? (
            <div className="max-w-lg mx-auto my-8 bg-white rounded-2xl border border-red-200 p-7 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#E53935] flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold text-[#24123B]">Route Permission Required</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Your current role (<strong>{user?.role}</strong>) does not have permission to open this specific module.
              </p>
              <button
                type="button"
                onClick={() => navigate(user?.defaultPath || meta.dashboardPath)}
                className="rounded-xl bg-[#7025C8] hover:bg-[#5c1da8] px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                Return to {resolvedPortalLabel} Dashboard
              </button>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Unsaved Critical Operation Guard Modal */}
      {pendingTransition && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="nav-guard-title"
          className="fixed inset-0 z-50 bg-[#24123B]/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-white rounded-2xl border border-amber-200 p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F0A51B]/15 text-[#9c6603] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h3 id="nav-guard-title" className="text-base font-bold text-[#24123B]">
                  Active Operation in Progress
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {guardMessage ||
                    'You have an unsaved critical form or active assignment note. Navigating away may discard your in-progress changes.'}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={cancelPendingTransition}
                className="rounded-xl bg-[#7025C8] hover:bg-[#5c1da8] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Stay on Current Page
              </button>
              <button
                type="button"
                onClick={confirmPendingTransition}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Leave Page
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
