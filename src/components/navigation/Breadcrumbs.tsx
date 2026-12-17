import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { BreadcrumbSegment } from '../../lib/navigation.ts';

interface BreadcrumbsProps {
  segments: BreadcrumbSegment[];
  onNavigate: (path: string) => void;
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({ segments, onNavigate }) => {
  if (segments.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="flex items-center overflow-x-auto no-scrollbar">
      <ol className="flex items-center gap-1 text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
        {segments.map((seg, idx) => (
          <li key={`${seg.label}-${idx}`} className="flex items-center gap-1">
            {idx > 0 && (
              <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
            )}
            {seg.isCurrent || !seg.path ? (
              <span
                aria-current={seg.isCurrent ? 'page' : undefined}
                className="font-semibold text-[#7025C8] truncate max-w-[180px] sm:max-w-[260px]"
              >
                {seg.label}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate(seg.path!)}
                className="hover:text-[#7025C8] hover:underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7025C8] rounded px-0.5 transition-colors cursor-pointer truncate max-w-[140px] sm:max-w-[200px]"
              >
                {seg.label}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
};
