import React, { useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Globe,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  MapPin,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useNavigation } from '../../context/NavigationContext.tsx';
import { groupNavItems, PORTAL_META, type PortalNavItem } from '../../lib/navigation.ts';
import type { PortalKey } from '../../lib/rbac.ts';
import { RapidAmbulanceSymbol } from './AppSidebar.tsx';
import { NavigationItem } from './NavigationItem.tsx';

interface MobileNavigationProps {
  portalId: Exclude<PortalKey, 'public'>;
  portalLabel: string;
  navItems: PortalNavItem[];
  activePath: string;
  badges?: Record<string, number | undefined>;
  onSelectNav: (item: PortalNavItem) => void;
  onNavigate: (path: string) => void;
  sidebarFooterNote?: React.ReactNode;
}

export const MobileNavigation: React.FC<MobileNavigationProps> = ({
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
  const { mobileMenuOpen, setMobileMenuOpen } = useNavigation();
  const meta = PORTAL_META[portalId];

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [mobileMenuOpen, setMobileMenuOpen]);

  const groups = groupNavItems(navItems);

  return (
    <>
      {/* Mobile Slide-Out Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label={`${portalLabel} navigation menu`}
        >
          <div
            className="fixed inset-0 bg-[#24123B]/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-76 max-w-[85vw] bg-[#24123B] text-white h-full z-10 flex flex-col shadow-2xl">
            <div className="flex items-center justify-between gap-2 px-4 h-16 border-b border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate(meta.dashboardPath);
                }}
                className="flex items-center gap-2.5 text-left cursor-pointer"
              >
                <span className="w-9 h-9 rounded-xl bg-[#7025C8] flex items-center justify-center shrink-0">
                  <RapidAmbulanceSymbol className="w-6 h-6" />
                </span>
                <div>
                  <span className="block text-sm font-display font-extrabold text-white leading-tight">
                    {portalLabel}
                  </span>
                  <span className="block text-[10px] text-purple-200/75 leading-tight mt-0.5">
                    RapidAmbulance
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg text-purple-200 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
              {groups.map((grp) => (
                <div key={grp.group} className="space-y-1">
                  <p className="px-3 pb-1 text-[10px] font-semibold text-purple-300/60 tracking-wide">
                    {grp.group}
                  </p>
                  {grp.items.map((item) => (
                    <NavigationItem
                      key={item.id}
                      label={item.label}
                      icon={item.icon}
                      active={item.path.toLowerCase() === activePath.toLowerCase()}
                      badge={badges[item.id]}
                      disabled={Boolean(item.unavailableReason)}
                      unavailableReason={item.unavailableReason}
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onSelectNav(item);
                      }}
                    />
                  ))}
                </div>
              ))}
            </nav>

            <div className="p-3 border-t border-white/10 space-y-2 shrink-0">
              {sidebarFooterNote && (
                <div className="rounded-xl bg-white/5 px-3 py-2 text-[11px] text-purple-100/80 leading-relaxed">
                  {sidebarFooterNote}
                </div>
              )}
              {user && (
                <div className="rounded-xl bg-white/5 px-3 py-2 text-[11px] text-purple-100 space-y-0.5">
                  <p className="font-bold text-white truncate">{user.fullName}</p>
                  <p className="text-purple-200/80 truncate">{user.role}</p>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('/services');
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-purple-200 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Public Services & Directory</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  logout().then(() => onNavigate('/login'));
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-200 hover:bg-red-500/20 hover:text-white cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Patient Portal Mobile Bottom Quick Navigation Bar */}
      {portalId === 'patient' && (
        <nav
          aria-label="Patient quick mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 px-2 py-1.5 flex items-center justify-around shadow-[0_-4px_16px_rgba(36,18,59,0.06)]"
        >
          {[
            { label: 'Home', path: '/patient/dashboard', icon: LayoutDashboard },
            { label: 'SOS', path: '/patient/emergencies/request', icon: AlertCircle, urgent: true },
            { label: 'Track', path: '/patient/track', icon: MapPin },
            { label: 'Hospitals', path: '/patient/hospitals', icon: Building2 },
          ].map((btn) => {
            const Icon = btn.icon;
            const active = activePath.toLowerCase() === btn.path;
            return (
              <button
                key={btn.path}
                type="button"
                onClick={() => onNavigate(btn.path)}
                className={`flex flex-col items-center justify-center min-w-[64px] py-1 rounded-xl text-[10px] font-bold transition-colors cursor-pointer ${
                  btn.urgent
                    ? 'text-[#E53935]'
                    : active
                      ? 'text-[#7025C8] bg-[#F4F0FA]'
                      : 'text-slate-600 hover:text-[#7025C8]'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" aria-hidden="true" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Dispatch Mobile Priority Bar (Queue & Live Map) */}
      {portalId === 'dispatch' && (
        <nav
          aria-label="Dispatch quick operations bar"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#24123B] text-white border-t border-white/10 px-3 py-1.5 flex items-center justify-around shadow-[0_-4px_16px_rgba(0,0,0,0.2)]"
        >
          {[
            { label: 'Command', path: '/dispatch/dashboard', icon: LayoutDashboard },
            { label: 'Queue', path: '/dispatch/queue', icon: AlertTriangle, badge: badges['requests'] },
            { label: 'Live Map', path: '/dispatch/map', icon: MapIcon },
          ].map((btn) => {
            const Icon = btn.icon;
            const active = activePath.toLowerCase() === btn.path;
            return (
              <button
                key={btn.path}
                type="button"
                onClick={() => onNavigate(btn.path)}
                className={`relative flex flex-col items-center justify-center min-w-[76px] py-1 rounded-xl text-[10px] font-bold transition-colors cursor-pointer ${
                  active ? 'bg-[#7025C8] text-white' : 'text-purple-200 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" aria-hidden="true" />
                <span>{btn.label}</span>
                {typeof btn.badge === 'number' && btn.badge > 0 && (
                  <span className="absolute top-0.5 right-3 rounded-full bg-[#E53935] text-white text-[9px] px-1 leading-tight tabular-nums">
                    {btn.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}
    </>
  );
};
