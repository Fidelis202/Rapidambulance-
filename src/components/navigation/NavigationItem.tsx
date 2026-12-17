import React from 'react';
import type { NavIconComponent } from '../../lib/navigation.ts';

interface NavigationItemProps {
  label: string;
  icon: NavIconComponent;
  active: boolean;
  collapsed?: boolean;
  badge?: number;
  disabled?: boolean;
  unavailableReason?: string;
  onClick: () => void;
}

export const NavigationItem: React.FC<NavigationItemProps> = ({
  label,
  icon: Icon,
  active,
  collapsed = false,
  badge,
  disabled = false,
  unavailableReason,
  onClick,
}) => {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={collapsed ? (unavailableReason ? `${label} — ${unavailableReason}` : label) : unavailableReason}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={`group relative w-full flex items-center ${
        collapsed ? 'justify-center px-2' : 'justify-between px-3'
      } py-2.5 rounded-xl text-left text-[13px] font-medium transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DFB9FF] ${
        disabled
          ? 'text-purple-300/35 cursor-not-allowed'
          : active
            ? 'bg-[#7025C8] text-white shadow-sm cursor-pointer'
            : 'text-[#F4F0FA]/80 hover:bg-white/10 hover:text-white cursor-pointer'
      }`}
    >
      <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        {!collapsed && <span className="truncate whitespace-nowrap">{label}</span>}
      </span>

      {!collapsed && typeof badge === 'number' && badge > 0 && (
        <span className="text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded-md bg-[#E53935] text-white shrink-0">
          {badge}
        </span>
      )}

      {collapsed && typeof badge === 'number' && badge > 0 && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#E53935]"
        />
      )}
    </button>
  );
};
