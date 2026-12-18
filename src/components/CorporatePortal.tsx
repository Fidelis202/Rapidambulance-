import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CreditCard,
  LayoutDashboard,
  PhoneCall,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { InsuranceHmoPanel } from './ecosystem/InsuranceHmoPanel.tsx';
import type { EmergencyRequest } from '../types/rapid.ts';

interface CorporateAccountItem {
  id: string;
  companyName: string;
  industry: string;
  contactPerson: string;
  email: string;
  phone: string;
  locationsSummary: string;
  planTier: string;
  coveragePct: number;
  employeeCount: number;
  validUntil: string;
  status: string;
}

interface StandbyItem {
  id: string;
  corporateId: string;
  eventTitle: string;
  location: string;
  startDate: string;
  ambulanceCategory: string;
  status: string;
}

interface CorporateEmployeeItem {
  id: string;
  corporateId: string;
  fullName: string;
  email: string;
  phone: string;
  department: string;
  employeeCode: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  status: string;
}

interface CorporatePortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type CorporateSection =
  | 'overview'
  | 'profile'
  | 'employees'
  | 'contacts'
  | 'coverage'
  | 'standby'
  | 'incidents'
  | 'invoices'
  | 'subscriptions'
  | 'reports'
  | 'notifications'
  | 'settings';

export const CorporatePortal: React.FC<CorporatePortalProps> = ({ pathname, onNavigate }) => {
  const { user } = useAuth();
  const { portalSearchQuery } = useNavigation();
  const perms = user?.permissions ?? [];
  const canManageOrg = perms.includes('corporate:manage_own');
  const canReadOwn = perms.includes('corporate:read_own');
  const canRequestStandby = perms.includes('corporate:standby_request');
  const canReadFinance = perms.includes('finance:read_own');

  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/corporate/dashboard';
  const section: CorporateSection = cleanPath.startsWith('/corporate/profile')
    ? 'profile'
    : cleanPath.startsWith('/corporate/employees') && canManageOrg
      ? 'employees'
      : cleanPath.startsWith('/corporate/contacts') && (canManageOrg || canReadOwn)
        ? 'contacts'
        : cleanPath.startsWith('/corporate/standby') && canRequestStandby
          ? 'standby'
          : cleanPath.startsWith('/corporate/coverage')
            ? 'coverage'
            : cleanPath.startsWith('/corporate/incidents')
              ? 'incidents'
              : cleanPath.startsWith('/corporate/subscriptions') && canReadFinance
                ? 'subscriptions'
                : cleanPath.startsWith('/corporate/invoices') && canReadFinance
                  ? 'invoices'
                  : cleanPath.startsWith('/corporate/reports')
                    ? 'reports'
                    : cleanPath.startsWith('/corporate/notifications')
                      ? 'notifications'
                      : cleanPath.startsWith('/corporate/settings')
                        ? 'settings'
                        : 'overview';

  const [account, setAccount] = useState<CorporateAccountItem | null>(null);
  const [standbys, setStandbys] = useState<StandbyItem[]>([]);
  const [employees, setEmployees] = useState<CorporateEmployeeItem[]>([]);
  const [corpIncidents, setCorpIncidents] = useState<EmergencyRequest[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [standbyForm, setStandbyForm] = useState({
    eventTitle: '',
    location: '',
    startDate: '2026-12-22',
    ambulanceCategory: 'ALS',
  });

  const [showEmpForm, setShowEmpForm] = useState(false);
  const [empForm, setEmpForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    department: 'Operations',
    employeeCode: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
  });

  const loadData = useCallback(async () => {
    const res = await authFetch('/api/v1/corporate/dashboard');
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Could not load bound corporate account.');
      return;
    }
    setErrorMsg(null);
    const acc = data.accounts?.[0] ?? null;
    setAccount(acc);
    setStandbys(data.standbys ?? []);
    setEmployees(data.employees ?? []);
    setCorpIncidents(data.incidents ?? []);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleBookStandby = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !canRequestStandby) return;
    const res = await authFetch(`/api/v1/corporate/${account.id}/standby`, {
      method: 'POST',
      body: JSON.stringify(standbyForm),
    });
    const data = await res.json();
    if (res.ok) {
      setStandbyForm({ eventTitle: '', location: '', startDate: '2026-12-22', ambulanceCategory: 'ALS' });
      setNotice(`Standby ambulance request booked for ${account.companyName}.`);
      loadData();
    } else {
      setNotice(data.error || 'Could not create standby booking.');
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageOrg) return;
    const res = await authFetch('/api/v1/corporate/employees', {
      method: 'POST',
      body: JSON.stringify(empForm),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Enrolled ${data.employee.fullName} into covered company staff directory.`);
      setShowEmpForm(false);
      setEmpForm({
        fullName: '',
        email: '',
        phone: '',
        department: 'Operations',
        employeeCode: '',
        emergencyContactName: '',
        emergencyContactPhone: '',
      });
      loadData();
    } else {
      setNotice(data.error || 'Failed to add employee.');
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredEmployees = useMemo(
    () => (q ? employees.filter((e) => `${e.fullName} ${e.email} ${e.department} ${e.employeeCode}`.toLowerCase().includes(q)) : employees),
    [employees, q],
  );
  const filteredIncidents = useMemo(
    () => (q ? corpIncidents.filter((i) => `${i.referenceCode} ${i.category} ${i.addressText} ${i.callerName}`.toLowerCase().includes(q)) : corpIncidents),
    [corpIncidents, q],
  );

  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/corporate/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'profile', path: '/corporate/profile', label: 'Organisation Profile', icon: Building2 },
    ...(canManageOrg ? [{ id: 'employees', path: '/corporate/employees', label: 'Employees', icon: Users, badge: employees.length || undefined }] : []),
    ...(canManageOrg || canReadOwn ? [{ id: 'contacts', path: '/corporate/contacts', label: 'Emergency Contacts', icon: PhoneCall }] : []),
    { id: 'coverage', path: '/corporate/coverage', label: 'Coverage Plans', icon: ShieldCheck },
    ...(canRequestStandby ? [{ id: 'standby', path: '/corporate/standby', label: 'Ambulance Standby', icon: CalendarClock }] : []),
    { id: 'incidents', path: '/corporate/incidents', label: 'Emergency Incidents', icon: AlertCircle, badge: corpIncidents.length || undefined },
    ...(canReadFinance ? [{ id: 'invoices', path: '/corporate/invoices', label: 'Invoices', icon: Receipt }] : []),
    ...(canReadFinance ? [{ id: 'subscriptions', path: '/corporate/subscriptions', label: 'Subscriptions', icon: CreditCard }] : []),
    { id: 'reports', path: '/corporate/reports', label: 'Usage Reports', icon: BarChart3 },
    { id: 'notifications', path: '/corporate/notifications', label: 'Notifications', icon: Bell },
    { id: 'settings', path: '/corporate/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <DashboardShell
      portalId="corporate"
      portalLabel="Corporate Portal"
      pageTitle={account ? account.companyName : 'Corporate & Institutional Coverage'}
      pageSubtitle={account ? `${account.industry} · ${account.locationsSummary}` : 'Enterprise & institutional standby retainers'}
      navItems={navItems}
      activeNavId={section}
      notificationCount={corpIncidents.length}
      badges={{ employees: employees.length || undefined, incidents: corpIncidents.length || undefined }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="Multi-tenant company isolation enforced: you can view only records belonging to your company."
    >
      <div className="space-y-6">
        {errorMsg && <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-[#E53935]">{errorMsg}</div>}
        {notice && (
          <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/25 px-4 py-3 text-xs font-semibold text-[#168A50] flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">Dismiss</button>
          </div>
        )}

        {section === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Current Plan</p>
                <p className="text-xl font-extrabold text-[#7025C8] mt-1">{account?.planTier.replace(/_/g, ' ') ?? 'ENTERPRISE'}</p>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">Valid until {account?.validUntil ?? '2026-12-31'}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Employee Coverage</p>
                <p className="text-2xl font-extrabold text-[#168A50] tabular-nums mt-1">{account?.coveragePct ?? 100}%</p>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">{account?.employeeCount ?? 0} covered staff</p>
              </div>
              {canManageOrg && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-xs text-slate-500">Standby Bookings</p>
                  <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{standbys.length}</p>
                </div>
              )}
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">{canManageOrg ? 'Company Incidents' : 'My Incidents'}</p>
                <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{corpIncidents.length}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#24123B]">Recent Covered Incidents</h2>
                  <button type="button" onClick={() => onNavigate('/corporate/incidents')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">View All →</button>
                </div>
                {corpIncidents.length === 0 ? (
                  <p className="text-xs text-slate-500">No corporate-covered emergency dispatches logged yet.</p>
                ) : (
                  corpIncidents.slice(0, 4).map((inc) => (
                    <div key={inc.id} className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-bold text-[#24123B]">{inc.referenceCode} · {inc.category}</p>
                        <p className="text-slate-500 mt-0.5">{inc.addressText}</p>
                      </div>
                      <span className="font-semibold text-[#168A50]">{inc.status.replace(/_/g, ' ')}</span>
                    </div>
                  ))
                )}
              </div>

              {canRequestStandby ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#24123B]">Active Standby Schedules</h2>
                    <button type="button" onClick={() => onNavigate('/corporate/standby')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">Book Standby →</button>
                  </div>
                  {standbys.length === 0 ? (
                    <p className="text-xs text-slate-500">No site or event standby bookings scheduled.</p>
                  ) : (
                    standbys.map((s) => (
                      <div key={s.id} className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold text-[#24123B]">{s.eventTitle}</p>
                          <p className="text-slate-500 mt-0.5">{s.location} · {s.startDate} · {s.ambulanceCategory}</p>
                        </div>
                        <span className="font-bold text-[#7025C8]">{s.status}</span>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
                  <h2 className="text-base font-bold text-[#24123B]">Your Corporate Emergency Benefit</h2>
                  <p className="text-slate-600 leading-relaxed">
                    You are covered at <strong>{account?.coveragePct ?? 100}%</strong> under {account?.companyName}. Any emergency SOS you trigger automatically routes with priority corporate medical coverage.
                  </p>
                  <button type="button" onClick={() => onNavigate('/emergency/request')} className="rounded-xl bg-[#E53935] text-white px-4 py-2.5 font-bold cursor-pointer">
                    Trigger Covered Emergency SOS
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {(section === 'employees' || section === 'contacts') && (canManageOrg || canReadOwn) && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#24123B]">
                {section === 'contacts' ? `Staff Emergency Contacts (${filteredEmployees.length})` : `Covered Staff Roster (${filteredEmployees.length})`}
              </h2>
              {canManageOrg && (
                <button type="button" onClick={() => setShowEmpForm(!showEmpForm)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
                  <Plus className="w-3.5 h-3.5" /> Enrol Employee
                </button>
              )}
            </div>

            {showEmpForm && canManageOrg && (
              <form onSubmit={handleAddEmployee} className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <input required placeholder="Employee Full Name *" value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                <input required type="email" placeholder="Work Email *" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                <input placeholder="Phone (+234...)" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                <input placeholder="Department" value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                <input placeholder="Staff ID / Code" value={empForm.employeeCode} onChange={(e) => setEmpForm({ ...empForm, employeeCode: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                <input placeholder="Emergency Contact Name" value={empForm.emergencyContactName} onChange={(e) => setEmpForm({ ...empForm, emergencyContactName: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                <div className="sm:col-span-3 flex justify-end gap-2">
                  <button type="button" onClick={() => setShowEmpForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white cursor-pointer">Cancel</button>
                  <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#7025C8] text-white font-semibold cursor-pointer">Save Covered Employee</button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Employee</th>
                    <th className="py-2.5 pr-4">Department & ID</th>
                    <th className="py-2.5 pr-4">Contact</th>
                    <th className="py-2.5 pr-4">Emergency Contact</th>
                    <th className="py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEmployees.map((emp) => (
                    <tr key={emp.id}>
                      <td className="py-3 pr-4 font-bold text-[#24123B]">{emp.fullName}</td>
                      <td className="py-3 pr-4 text-slate-600">{emp.department} · {emp.employeeCode || '—'}</td>
                      <td className="py-3 pr-4 text-slate-600">{emp.email} · {emp.phone}</td>
                      <td className="py-3 pr-4 text-slate-600">{emp.emergencyContactName} ({emp.emergencyContactPhone})</td>
                      <td className="py-3 font-semibold text-[#168A50]">{emp.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {(section === 'coverage' || section === 'standby') && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {canRequestStandby && (
                <form onSubmit={handleBookStandby} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs h-fit">
                  <h2 className="text-base font-bold text-[#24123B] flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-[#7025C8]" />
                    Book Dedicated Standby Ambulance
                  </h2>
                  <input required placeholder="Event or Site Shift Title" value={standbyForm.eventTitle} onChange={(e) => setStandbyForm({ ...standbyForm, eventTitle: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                  <input required placeholder="Location (e.g. Ikoyi Terminal)" value={standbyForm.location} onChange={(e) => setStandbyForm({ ...standbyForm, location: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                  <div className="grid grid-cols-2 gap-2">
                    <input required type="date" value={standbyForm.startDate} onChange={(e) => setStandbyForm({ ...standbyForm, startDate: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2.5" />
                    <select value={standbyForm.ambulanceCategory} onChange={(e) => setStandbyForm({ ...standbyForm, ambulanceCategory: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
                      <option value="ALS">ALS Mobile ICU</option>
                      <option value="BLS">BLS Unit</option>
                      <option value="MATERNITY">Maternity Unit</option>
                    </select>
                  </div>
                  <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-2.5 text-white font-bold cursor-pointer">Request Standby Ambulance</button>
                </form>
              )}

              <div className={`${canRequestStandby ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white rounded-2xl border border-slate-200 p-5 space-y-3`}>
                <h2 className="text-base font-bold text-[#24123B]">{canRequestStandby ? `Scheduled Standby Deployments (${standbys.length})` : 'Company Plan Benefits'}</h2>
                {canRequestStandby ? (
                  standbys.length === 0 ? (
                    <p className="text-xs text-slate-500">No standby schedules created yet.</p>
                  ) : (
                    standbys.map((s) => (
                      <div key={s.id} className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold text-sm text-[#24123B]">{s.eventTitle}</p>
                          <p className="text-slate-500 mt-0.5">{s.location} · {s.startDate} · {s.ambulanceCategory}</p>
                        </div>
                        <span className="font-bold text-[#168A50]">{s.status}</span>
                      </div>
                    ))
                  )
                ) : (
                  <div className="text-xs text-slate-600 space-y-2">
                    <p><strong>Organization:</strong> {account?.companyName}</p>
                    <p><strong>Plan Tier:</strong> {account?.planTier}</p>
                    <p><strong>Coverage Rate:</strong> {account?.coveragePct}% of emergency ambulance dispatches</p>
                    <p><strong>Locations Covered:</strong> {account?.locationsSummary}</p>
                  </div>
                )}
              </div>
            </div>
            {section === 'coverage' && <InsuranceHmoPanel />}
          </div>
        )}

        {(section === 'incidents' || section === 'notifications') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-[#24123B]">
              {section === 'notifications' ? 'Corporate Incident Alerts' : canManageOrg ? 'All Company-Covered Emergency Incidents' : 'My Covered Incidents'}
            </h2>
            {filteredIncidents.length === 0 ? (
              <p className="text-xs text-slate-500">No corporate-covered dispatches logged yet.</p>
            ) : (
              filteredIncidents.map((inc) => (
                <div key={inc.id} className="rounded-xl border border-slate-200 p-4 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-sm text-[#24123B]">{inc.referenceCode} · {inc.category}</p>
                    <p className="text-slate-600 mt-0.5">{inc.addressText} · Caller: {inc.callerName}</p>
                  </div>
                  <span className="font-bold text-[#7025C8]">{inc.status.replace(/_/g, ' ')}</span>
                </div>
              ))
            )}
          </div>
        )}

        {(section === 'invoices' || section === 'subscriptions') && canReadFinance && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
            <h2 className="text-base font-bold text-[#24123B]">{section === 'subscriptions' ? 'Corporate Coverage Subscription' : 'Retainer & Corporate Billing'}</h2>
            <p className="text-slate-600">
              Active Retainer Plan: <strong>{account?.planTier}</strong> · Covered Headcount: <strong>{account?.employeeCount}</strong> · Valid Until: <strong>{account?.validUntil}</strong>
            </p>
          </div>
        )}

        {(section === 'profile' || section === 'reports' || section === 'settings') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
            <h2 className="text-base font-bold text-[#24123B]">
              {section === 'reports' ? 'Corporate Usage Summary' : section === 'settings' ? 'Corporate Portal Settings' : 'Organisation Profile'}
            </h2>
            <p><strong>Company:</strong> {account?.companyName || 'Bound Corporate Client'}</p>
            <p><strong>Industry & Locations:</strong> {account?.industry} · {account?.locationsSummary}</p>
            <p><strong>Primary Contact:</strong> {account?.contactPerson} ({account?.email})</p>
          </div>
        )}
      </div>
    </DashboardShell>
  );
};
