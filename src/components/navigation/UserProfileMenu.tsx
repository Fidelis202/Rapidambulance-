import React, { useEffect, useRef, useState } from 'react';
import { Bell, ChevronDown, LogOut, Settings, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { PORTAL_META } from '../../lib/navigation.ts';
import type { PortalKey } from '../../lib/rbac.ts';

interface UserProfileMenuProps {
  portalId: Exclude<PortalKey, 'public'>;
  onNavigate: (path: string) => void;
}

export const UserProfileMenu: React.FC<UserProfileMenuProps> = ({ portalId, onNavigate }) => {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  if (!user) return null;

  const meta = PORTAL_META[portalId];
  const initials = user.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || '')
    .join('') || 'RA';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account profile menu"
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-[#F4F0FA]/60 hover:border-[#7025C8]/40 px-2.5 py-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7025C8] cursor-pointer"
      >
        <span className="w-7 h-7 rounded-lg bg-[#7025C8] text-white text-xs font-bold flex items-center justify-center shrink-0">
          {initials}
        </span>
        <span className="hidden md:block text-left leading-tight max-w-[140px]">
          <span className="block text-xs font-semibold text-[#24123B] truncate">
            {user.fullName}
          </span>
          <span className="block text-[10px] text-slate-500 truncate">{user.role}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-slate-200 shadow-lg py-2 z-50 text-xs"
        >
          <div className="px-4 py-2.5 border-b border-slate-100 space-y-0.5">
            <p className="font-bold text-[#24123B] truncate">{user.fullName}</p>
            <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
            <p className="text-[10px] font-semibold text-[#7025C8] pt-0.5">
              {user.role} · {user.accountStatus}
            </p>
          </div>

          <div className="py-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onNavigate(meta.profilePath);
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2 text-left font-medium text-slate-700 hover:bg-[#F4F0FA] hover:text-[#7025C8] cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>My Profile</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onNavigate(meta.notificationsPath);
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2 text-left font-medium text-slate-700 hover:bg-[#F4F0FA] hover:text-[#7025C8] cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Notifications</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onNavigate(meta.settingsPath);
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2 text-left font-medium text-slate-700 hover:bg-[#F4F0FA] hover:text-[#7025C8] cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Account Settings</span>
            </button>
          </div>

          <div className="border-t border-slate-100 pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                logout().then(() => onNavigate('/login'));
              }}
              className="w-full flex items-center gap-2.5 px-4 py-2 text-left font-semibold text-[#E53935] hover:bg-red-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
