import React from 'react';
import { Globe, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useNavigation } from '../../context/NavigationContext.tsx';
import { groupNavItems, PORTAL_META, type PortalNavItem } from '../../lib/navigation.ts';
import type { PortalKey } from '../../lib/rbac.ts';
import { NavigationItem } from './NavigationItem.tsx';

interface AppSidebarProps {
  portalId: Exclude<PortalKey, 'public'>;
  portalLabel: string;
  navItems: PortalNavItem[];
  activePath: string;
  badges?: Record<string, number | undefined>;
  onSelectNav: (item: PortalNavItem) => void;
  onNavigate: (path: string) => void;
  sidebarFooterNote?: React.ReactNode;
}

export const RapidAmbulanceSymbol: React.FC<{ className?: string }> = ({
  className = 'w-8 h-8',
}) => (
  <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
    <g transform="translate(32 32)">
      <rect x="-7" y="-26" width="14" height="52" rx="2.5" fill="#FFFFFF" />
      <rect x="-7" y="-26" width="14" height="52" rx="2.5" transform="rotate(58)" fill="#FFFFFF" />
      <rect x="-7" y="-26" width="14" height="52" rx="2.5" transform="rotate(-58)" fill="#FFFFFF" />
      <path
        d="M-21 1 H-10 L-6 -9 L-1 10 L4 -12 L9 5 L12 1 H21"
        fill="none"
        stroke="#7025C8"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  </svg>
);

export const AppSidebar: React.FC<AppSidebarProps> = ({
  portalId,
  portalLabel,
  navItems,
  activePath,
  badges = {},
  onSelectNav,
  onNavigate,
  sidebarFooterNote,
}) => {
  const { user, logout } = useAuth();
  const { sidebarCollapsed, toggleSidebarCollapsed } = useNavigation();
  const meta = PORTAL_META[portalId];

  const groups = groupNavItems(navItems);

  return (
    <aside
      aria-label={`${portalLabel} navigation`}
      className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 bg-[#24123B] text-white z-30 transition-all duration-200 border-r border-white/10 ${
        sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
      }`}
    >
      {/* Top Symbol-Only Brand + Collapse Control */}
      <div
        className={`flex items-center ${
          sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
        } h-16 border-b border-white/10 shrink-0`}
      >
        <button
          type="button"
          onClick={() => onNavigate(meta.dashboardPath)}
          title={`${portalLabel} Dashboard`}
          aria-label={`Go to ${portalLabel} Dashboard`}
          className="flex items-center gap-2.5 text-left rounded-xl p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DFB9FF] cursor-pointer min-w-0"
        >
          <span className="w-9 h-9 rounded-xl bg-[#7025C8] flex items-center justify-center shrink-0 shadow-xs">
            <RapidAmbulanceSymbol className="w-6 h-6" />
          </span>
          {!sidebarCollapsed && (
            <span className="min-w-0">
              <span className="block text-sm font-display font-extrabold text-white truncate leading-tight">
                {portalLabel}
              </span>
              <span className="block text-[10px] text-purple-200/75 truncate leading-tight mt-0.5">
                RapidAmbulance
              </span>
            </span>
          )}
        </button>

        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="p-1.5 rounded-lg text-purple-200/80 hover:text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DFB9FF] cursor-pointer shrink-0"
          >
            <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {sidebarCollapsed && (
        <div className="flex justify-center py-2 border-b border-white/10 shrink-0">
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="p-1.5 rounded-lg text-purple-200/80 hover:text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DFB9FF] cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Independent Portal Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
        {groups.map((grp) => (
          <div key={grp.group} className="space-y-1">
            {!sidebarCollapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold text-purple-300/60 tracking-wide">
                {grp.group}
              </p>
            )}
            {grp.items.map((item) => {
              const isActive = item.path.toLowerCase() === activePath.toLowerCase();
              return (
                <NavigationItem
                  key={item.id}
                  label={item.label}
                  icon={item.icon}
                  active={isActive}
                  collapsed={sidebarCollapsed}
                  badge={badges[item.id]}
                  disabled={Boolean(item.unavailableReason)}
                  unavailableReason={item.unavailableReason}
                  onClick={() => onSelectNav(item)}
                />
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Scope Info, Public Directory & Logout */}
      <div className="p-3 border-t border-white/10 space-y-2 shrink-0">
        {!sidebarCollapsed && sidebarFooterNote && (
          <div className="rounded-xl bg-white/5 px-3 py-2 text-[11px] text-purple-100/80 leading-relaxed">
            {sidebarFooterNote}
          </div>
        )}

        {!sidebarCollapsed && user && (
          <div className="rounded-xl bg-white/5 px-3 py-2 text-[11px] text-purple-100 space-y-0.5">
            <p className="font-bold text-white truncate">{user.fullName}</p>
            <p className="text-purple-200/80 truncate">{user.role}</p>
          </div>
        )}

        <button
          type="button"
          onClick={() => onNavigate('/services')}
          title="Public Services & Directory"
          aria-label="Public Services and Directory"
          className={`w-full flex items-center ${
            sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
          } py-2 rounded-xl text-xs font-semibold text-purple-200 hover:bg-white/10 hover:text-white transition-colors cursor-pointer`}
        >
          <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!sidebarCollapsed && <span className="truncate">Public Services</span>}
        </button>

        <button
          type="button"
          onClick={() => logout().then(() => onNavigate('/login'))}
          title="Sign Out"
          aria-label="Sign Out"
          className={`w-full flex items-center ${
            sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
          } py-2 rounded-xl text-xs font-semibold text-red-200 hover:bg-red-500/20 hover:text-white transition-colors cursor-pointer`}
        >
          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!sidebarCollapsed && <span className="truncate">Sign Out</span>}
        </button>
      </div>
    </aside>
  );
};
