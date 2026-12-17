import React from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Ambulance,
  Building2,
  CheckCircle2,
  Clock,
  ClipboardCheck,
  Filter,
  Navigation,
  ShieldAlert,
  Timer,
} from 'lucide-react';
import type { DispatchOverviewKpis } from '../../types/rapid.ts';

export interface DispatchFilterState {
  range: 'today' | '24h' | '7d' | '30d' | 'custom';
  startDate: string;
  endDate: string;
  state: string;
  lga: string;
  territory: string;
  category: string;
  providerId: string;
}

interface DispatchKPIBarProps {
  kpis: DispatchOverviewKpis | null;
  filters: DispatchFilterState;
  filterOptions: {
    states: string[];
    lgas: string[];
    territories: string[];
    categories: string[];
    providers: Array<{ id: string; businessName: string }>;
  };
  onChangeFilters: (next: Partial<DispatchFilterState>) => void;
  onQuickFilter?: (preset: { status?: string; priority?: string }) => void;
}

export const DispatchKPIBar: React.FC<DispatchKPIBarProps> = ({
  kpis,
  filters,
  filterOptions,
  onChangeFilters,
  onQuickFilter,
}) => {
  const cards = [
    {
      label: 'Active Emergencies',
      value: kpis?.activeEmergencies ?? 0,
      accent: 'text-[#24123B]',
      icon: Activity,
      onClick: () => onQuickFilter?.({ status: 'ACTIVE', priority: 'ALL' }),
    },
    {
      label: 'Awaiting Dispatch',
      value: kpis?.awaitingDispatch ?? 0,
      accent: 'text-[#F0A51B]',
      icon: AlertTriangle,
      onClick: () => onQuickFilter?.({ status: 'AWAITING_ASSIGNMENT', priority: 'ALL' }),
    },
    {
      label: 'Critical Priority',
      value: kpis?.criticalEmergencies ?? 0,
      accent: 'text-[#E53935]',
      icon: AlertOctagon,
      onClick: () => onQuickFilter?.({ status: 'ACTIVE', priority: 'CRITICAL' }),
    },
    {
      label: 'Available Units',
      value: kpis ? `${kpis.availableAmbulances}/${kpis.totalAmbulances}` : '0/0',
      accent: 'text-[#168A50]',
      icon: Ambulance,
    },
    {
      label: 'En Route / Active',
      value: kpis?.ambulancesEnRoute ?? 0,
      accent: 'text-[#7025C8]',
      icon: Navigation,
    },
    {
      label: 'Receiving Hospitals',
      value: kpis ? `${kpis.receivingHospitals}/${kpis.totalHospitals}` : '0/0',
      accent: 'text-[#168A50]',
      icon: Building2,
    },
    {
      label: 'Pending Referrals',
      value: kpis?.pendingHospitalReferrals ?? 0,
      accent: 'text-[#24123B]',
      icon: ClipboardCheck,
    },
    {
      label: 'Avg Ack Time',
      value: kpis?.avgAckMinutes !== null && kpis?.avgAckMinutes !== undefined ? `${kpis.avgAckMinutes}m` : '—',
      accent: 'text-[#7025C8]',
      icon: Clock,
    },
    {
      label: 'Avg Arrival Time',
      value: kpis?.avgArrivalMinutes !== null && kpis?.avgArrivalMinutes !== undefined ? `${kpis.avgArrivalMinutes}m` : '—',
      accent: 'text-[#24123B]',
      icon: Timer,
    },
    {
      label: 'Completed Today',
      value: kpis?.completedToday ?? 0,
      accent: 'text-[#168A50]',
      icon: CheckCircle2,
    },
    {
      label: 'Escalated',
      value: kpis?.escalatedIncidents ?? 0,
      accent: 'text-[#E53935]',
      icon: ShieldAlert,
      onClick: () => onQuickFilter?.({ status: 'ESCALATED', priority: 'ALL' }),
    },
    {
      label: 'Timeouts / Rejects',
      value: kpis?.failedOrTimedOutAssignments ?? 0,
      accent: 'text-[#F0A51B]',
      icon: AlertTriangle,
    },
  ];

  return (
    <div className="space-y-3">
      {/* Real-Data Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#24123B] mr-1">
          <Filter className="w-3.5 h-3.5 text-[#7025C8]" />
          Command Filters
        </span>

        <select
          value={filters.range}
          onChange={(e) => onChangeFilters({ range: e.target.value as DispatchFilterState['range'] })}
          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
          aria-label="Timeframe filter"
        >
          <option value="today">Today</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="custom">Custom range</option>
        </select>

        {filters.range === 'custom' && (
          <>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => onChangeFilters({ startDate: e.target.value })}
              className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
            />
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => onChangeFilters({ endDate: e.target.value })}
              className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
            />
          </>
        )}

        <select
          value={filters.territory}
          onChange={(e) => onChangeFilters({ territory: e.target.value })}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
          aria-label="Territory filter"
        >
          <option value="">All Territories</option>
          {filterOptions.territories.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>

        <select
          value={filters.lga}
          onChange={(e) => onChangeFilters({ lga: e.target.value })}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
          aria-label="LGA filter"
        >
          <option value="">All LGAs</option>
          {filterOptions.lgas.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>

        <select
          value={filters.category}
          onChange={(e) => onChangeFilters({ category: e.target.value })}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
          aria-label="Category filter"
        >
          <option value="">All Categories</option>
          {filterOptions.categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          value={filters.providerId}
          onChange={(e) => onChangeFilters({ providerId: e.target.value })}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
          aria-label="Provider filter"
        >
          <option value="">All Providers</option>
          {filterOptions.providers.map((p) => (
            <option key={p.id} value={p.id}>{p.businessName}</option>
          ))}
        </select>
      </div>

      {/* 12 Live Operational KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {cards.map((c) => {
          const Icon = c.icon;
          const Tag = c.onClick ? 'button' : 'div';
          return (
            <Tag
              key={c.label}
              {...(c.onClick ? { type: 'button' as const, onClick: c.onClick } : {})}
              className={`bg-white rounded-xl border border-slate-200 p-3 text-left flex items-center justify-between gap-2 ${
                c.onClick ? 'hover:border-[#7025C8]/60 cursor-pointer transition-colors' : ''
              }`}
            >
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500 truncate">{c.label}</p>
                <p className={`text-lg font-extrabold tabular-nums mt-0.5 ${c.accent}`}>{c.value}</p>
              </div>
              <Icon className={`w-4 h-4 shrink-0 ${c.accent} opacity-85`} />
            </Tag>
          );
        })}
      </div>
    </div>
  );
};
