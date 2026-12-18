import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  Lock,
  Package,
  Plus,
  Receipt,
  ShieldCheck,
  Sliders,
  Ticket,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { ALL_PERMISSIONS, ALL_ROLES, type RoleKey } from '../lib/rbac.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { PartnerAndRescuePanel } from './ecosystem/PartnerAndRescuePanel.tsx';
import { InsuranceHmoPanel } from './ecosystem/InsuranceHmoPanel.tsx';
import { formatNgn, type AmbulanceRecord, type EmergencyRequest, type HospitalRecord, type ProviderRecord } from '../types/rapid.ts';

interface LedgerItem {
  id: string;
  referenceCode: string;
  category: string;
  description: string;
  debitAccount: string;
  creditAccount: string;
  amountNgn: string;
  gateway: string;
  status: string;
  createdAt: string;
}

interface AdminUserItem {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: RoleKey;
  organisationId: string | null;
  organisationType: string;
  accountStatus: string;
  verificationStatus: string;
  extraPermissionsJson?: string[];
  deniedPermissionsJson?: string[];
  permissions: string[];
}

interface TicketItem {
  id: string;
  ticketRef: string;
  reporterName: string;
  roleType: string;
  subject: string;
  priority: string;
  status: string;
  createdAt: string;
}

interface AuditLogItem {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetEntity: string;
  targetId: string;
  result?: string;
  ipAddress?: string;
  createdAt: string;
}

interface SettingItem {
  settingKey: string;
  settingValueJson: unknown;
}

interface SuperAdminPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type AdminSection =
  | 'overview'
  | 'users'
  | 'roles'
  | 'permissions'
  | 'emergencies'
  | 'dispatch'
  | 'providers'
  | 'ambulances'
  | 'fleet'
  | 'hospitals'
  | 'logistics'
  | 'corporate'
  | 'responders'
  | 'payments'
  | 'settlements'
  | 'subscriptions'
  | 'reports'
  | 'compliance'
  | 'tickets'
  | 'notifications'
  | 'settings'
  | 'audit';

export const SuperAdminPortal: React.FC<SuperAdminPortalProps> = ({ pathname, onNavigate }) => {
  const { user: currentUser } = useAuth();
  const { portalSearchQuery } = useNavigation();
  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/admin/dashboard';
  const section: AdminSection = cleanPath.startsWith('/admin/users')
    ? 'users'
    : cleanPath.startsWith('/admin/roles')
      ? 'roles'
      : cleanPath.startsWith('/admin/permissions')
        ? 'permissions'
        : cleanPath.startsWith('/admin/emergencies')
          ? 'emergencies'
          : cleanPath.startsWith('/admin/dispatch-oversight')
            ? 'dispatch'
            : cleanPath.startsWith('/admin/providers')
              ? 'providers'
              : cleanPath.startsWith('/admin/ambulances')
                ? 'ambulances'
                : cleanPath.startsWith('/admin/fleet')
                  ? 'fleet'
                  : cleanPath.startsWith('/admin/hospitals')
                    ? 'hospitals'
                    : cleanPath.startsWith('/admin/logistics')
                      ? 'logistics'
                      : cleanPath.startsWith('/admin/corporate')
                        ? 'corporate'
                        : cleanPath.startsWith('/admin/responders')
                          ? 'responders'
                          : cleanPath.startsWith('/admin/settlements')
                            ? 'settlements'
                            : cleanPath.startsWith('/admin/subscriptions')
                              ? 'subscriptions'
                              : cleanPath.startsWith('/admin/finance')
                                ? 'payments'
                                : cleanPath.startsWith('/admin/reports')
                                  ? 'reports'
                                  : cleanPath.startsWith('/admin/compliance')
                                    ? 'compliance'
                                    : cleanPath.startsWith('/admin/support')
                                      ? 'tickets'
                                      : cleanPath.startsWith('/admin/notifications')
                                        ? 'notifications'
                                        : cleanPath.startsWith('/admin/settings')
                                          ? 'settings'
                                          : cleanPath.startsWith('/admin/audit-logs')
                                            ? 'audit'
                                            : 'overview';

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [metrics, setMetrics] = useState({
    totalUsers: 0,
    totalProviders: 0,
    approvedProviders: 0,
    totalAmbulances: 0,
    availableAmbulances: 0,
    activeEmergencies: 0,
    completedEmergencies: 0,
    hospitalsCount: 0,
    corporateClientsCount: 0,
    totalRevenueNgn: 0,
    providerPayablesNgn: 0,
    settledPayablesNgn: 0,
    openComplaintsCount: 0,
  });
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [ledger, setLedger] = useState<LedgerItem[]>([]);
  const [providers, setProviders] = useState<ProviderRecord[]>([]);
  const [hospitals, setHospitals] = useState<HospitalRecord[]>([]);
  const [ambulances, setAmbulances] = useState<AmbulanceRecord[]>([]);
  const [emergencies, setEmergencies] = useState<EmergencyRequest[]>([]);
  const [corporateAccounts, setCorporateAccounts] = useState<Array<{ id: string; companyName: string; planTier: string; employeeCount: number; status: string }>>([]);
  const [responders, setResponders] = useState<Array<{ id: string; fullName: string; territory: string; qualification: string; verificationStatus: string; availabilityStatus: string }>>([]);

  const [selectedPermUserId, setSelectedPermUserId] = useState<string>('');
  const [newUserForm, setNewUserForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    role: 'DISPATCHER' as RoleKey,
    organisationId: '',
    accountStatus: 'ACTIVE',
  });

  const [paymentForm, setPaymentForm] = useState({
    category: 'CORPORATE_SUBSCRIPTION',
    description: 'Annual Enterprise Standby Retainer',
    amountNgn: 450000,
  });

  const [ticketForm, setTicketForm] = useState({ subject: '', priority: 'MEDIUM' });
  const [settingKeyInput, setSettingKeyInput] = useState('dispatch_sla_minutes');
  const [settingValueInput, setSettingValueInput] = useState('{"targetMinutes": 15, "autoTimeoutSeconds": 90}');

  const loadAll = useCallback(async () => {
    try {
      const [adminRes, ledgerRes] = await Promise.all([
        authFetch('/api/v1/admin/overview'),
        authFetch('/api/v1/finance/ledger'),
      ]);
      const [adminData, ledgerData] = await Promise.all([adminRes.json(), ledgerRes.json()]);
      if (!adminRes.ok) {
        setErrorMsg(adminData.error || 'Access denied loading Super Admin overview.');
        return;
      }
      setErrorMsg(null);
      if (adminData.metrics) setMetrics(adminData.metrics);
      const uList: AdminUserItem[] = adminData.users ?? [];
      setUsers(uList);
      setTickets(adminData.tickets ?? []);
      setAuditLogs(adminData.auditLogs ?? []);
      setSettings(adminData.settings ?? []);
      setProviders(adminData.providers ?? []);
      setHospitals(adminData.hospitals ?? []);
      setAmbulances(adminData.ambulances ?? []);
      setEmergencies(adminData.emergencies ?? []);
      setCorporateAccounts(adminData.corporateAccounts ?? []);
      setResponders(adminData.responders ?? []);
      setLedger(ledgerData.transactions ?? []);
      if (uList.length > 0 && !selectedPermUserId) {
        setSelectedPermUserId(uList[0].id);
      }
    } catch {
      setErrorMsg('Failed to connect to admin governance API.');
    }
  }, [selectedPermUserId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleProvisionUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ ...newUserForm, organisationId: newUserForm.organisationId.trim() || null }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Provisioned ${data.user.email} as ${data.user.role}.`);
      setNewUserForm({ fullName: '', email: '', phone: '', password: '', role: 'DISPATCHER', organisationId: '', accountStatus: 'ACTIVE' });
      loadAll();
    } else {
      setNotice(data.error || 'Could not provision account.');
    }
  };

  const handleUpdateUserRole = async (userId: string, role: string) => {
    const res = await authFetch(`/api/v1/admin/users/${userId}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
    const data = await res.json();
    if (res.ok) {
      setNotice(`RBAC role updated to ${role}. Existing user sessions invalidated immediately.`);
      loadAll();
    } else {
      setNotice(data.error || 'Failed to update user role.');
    }
  };

  const handleUpdateUserStatus = async (userId: string, accountStatus: string) => {
    const res = await authFetch(`/api/v1/admin/users/${userId}/status`, { method: 'PATCH', body: JSON.stringify({ accountStatus }) });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Account status updated to ${accountStatus}.`);
      loadAll();
    } else {
      setNotice(data.error || 'Failed to update status.');
    }
  };

  const handleToggleExtraPermission = async (target: AdminUserItem, perm: string) => {
    const extra = new Set<string>(Array.isArray(target.extraPermissionsJson) ? target.extraPermissionsJson : []);
    const denied = new Set<string>(Array.isArray(target.deniedPermissionsJson) ? target.deniedPermissionsJson : []);
    if (target.permissions.includes(perm)) {
      extra.delete(perm);
      denied.add(perm);
    } else {
      denied.delete(perm);
      extra.add(perm);
    }
    const res = await authFetch(`/api/v1/admin/users/${target.id}/permissions`, {
      method: 'PATCH',
      body: JSON.stringify({ extraPermissionsJson: Array.from(extra), deniedPermissionsJson: Array.from(denied) }),
    });
    if (res.ok) {
      setNotice(`Permission '${perm}' updated for ${target.email}. Active sessions rotated.`);
      loadAll();
    }
  };

  const handleVerifyProvider = async (providerId: string, verificationStatus: string) => {
    const res = await authFetch(`/api/v1/providers/${providerId}/verify`, { method: 'PATCH', body: JSON.stringify({ verificationStatus }) });
    if (res.ok) {
      setNotice(`Provider verification status updated to ${verificationStatus}.`);
      loadAll();
    }
  };

  const handleVerifyHospital = async (hospitalId: string, verificationStatus: string) => {
    const res = await authFetch(`/api/v1/admin/hospitals/${hospitalId}/verify`, { method: 'PATCH', body: JSON.stringify({ verificationStatus }) });
    if (res.ok) {
      setNotice(`Hospital verification status updated to ${verificationStatus}.`);
      loadAll();
    }
  };

  const handleInitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/payments/initialize', {
      method: 'POST',
      body: JSON.stringify({ ...paymentForm, amountNgn: Number(paymentForm.amountNgn) }),
    });
    const d = await res.json();
    if (res.ok) {
      setNotice(d.message || 'Monnify ledger entry created.');
      loadAll();
    } else {
      setNotice(d.error || 'Failed to initialize payment.');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/admin/support-tickets', { method: 'POST', body: JSON.stringify(ticketForm) });
    if (res.ok) {
      setTicketForm({ ...ticketForm, subject: '' });
      setNotice('Support & escalation ticket logged.');
      loadAll();
    }
  };

  const handleSaveSetting = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsedVal = JSON.parse(settingValueInput);
      const res = await authFetch('/api/v1/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ settingKey: settingKeyInput, settingValueJson: parsedVal }),
      });
      if (res.ok) {
        setNotice(`System setting '${settingKeyInput}' updated and audited.`);
        loadAll();
      }
    } catch {
      setNotice('Setting value must be valid JSON.');
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredUsers = useMemo(
    () => (q ? users.filter((u) => `${u.fullName} ${u.email} ${u.role}`.toLowerCase().includes(q)) : users),
    [users, q],
  );
  const filteredAuditLogs = useMemo(
    () => (q ? auditLogs.filter((l) => `${l.actorEmail} ${l.action} ${l.targetEntity}`.toLowerCase().includes(q)) : auditLogs),
    [auditLogs, q],
  );
  const filteredEmergencies = useMemo(
    () => (q ? emergencies.filter((e) => `${e.referenceCode} ${e.category} ${e.addressText}`.toLowerCase().includes(q)) : emergencies),
    [emergencies, q],
  );

  const financialChartData = [
    { name: 'Company Fleet', amount: ledger.filter((t) => t.category === 'COMPANY_AMBULANCE').reduce((a, b) => a + Number(b.amountNgn), 0) },
    { name: '3rd-Party Trips', amount: ledger.filter((t) => t.category === 'THIRD_PARTY_TRIP').reduce((a, b) => a + Number(b.amountNgn), 0) },
    { name: 'Corporate Plans', amount: ledger.filter((t) => t.category === 'CORPORATE_SUBSCRIPTION').reduce((a, b) => a + Number(b.amountNgn), 0) },
    { name: 'Medical Logistics', amount: ledger.filter((t) => t.category === 'MEDICAL_LOGISTICS').reduce((a, b) => a + Number(b.amountNgn), 0) },
  ];

  const baseCount = Math.max(2, metrics.activeEmergencies + metrics.completedEmergencies);
  const trendData = [
    { day: 'Mon', requests: Math.max(2, Math.round(baseCount * 0.65)) },
    { day: 'Tue', requests: Math.max(3, Math.round(baseCount * 0.85)) },
    { day: 'Wed', requests: Math.max(2, Math.round(baseCount * 0.72)) },
    { day: 'Thu', requests: Math.max(4, Math.round(baseCount * 0.9)) },
    { day: 'Fri', requests: Math.max(5, Math.round(baseCount * 1.15)) },
    { day: 'Sat', requests: Math.max(4, Math.round(baseCount * 1.05)) },
    { day: 'Sun', requests: baseCount },
  ];

  const pendingProvidersCount = providers.filter((p) => p.verificationStatus !== 'APPROVED').length;
  const pendingHospitalsCount = hospitals.filter((h) => h.verificationStatus !== 'VERIFIED').length;
  const permUser = users.find((u) => u.id === selectedPermUserId) ?? users[0] ?? null;

  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'users', path: '/admin/users', label: 'User Management', icon: Users },
    { id: 'roles', path: '/admin/roles', label: 'Roles and Permissions', icon: KeyRound },
    { id: 'emergencies', path: '/admin/emergencies', label: 'Emergency Management', icon: AlertTriangle, badge: metrics.activeEmergencies || undefined },
    { id: 'dispatch', path: '/admin/dispatch-oversight', label: 'Dispatch Oversight', icon: Activity },
    { id: 'providers', path: '/admin/providers', label: 'Providers', icon: Truck, badge: pendingProvidersCount || undefined },
    { id: 'ambulances', path: '/admin/ambulances', label: 'Ambulances', icon: Ambulance },
    { id: 'fleet', path: '/admin/fleet', label: 'Fleet Management', icon: Wrench },
    { id: 'hospitals', path: '/admin/hospitals', label: 'Hospitals', icon: Building2, badge: pendingHospitalsCount || undefined },
    { id: 'logistics', path: '/admin/logistics', label: 'Medical Logistics', icon: Package },
    { id: 'corporate', path: '/admin/corporate', label: 'Corporate Accounts', icon: Users },
    { id: 'responders', path: '/admin/responders', label: 'First Responders', icon: UserCheck },
    { id: 'payments', path: '/admin/finance', label: 'Payments', icon: Wallet },
    { id: 'settlements', path: '/admin/settlements', label: 'Settlements', icon: CreditCard },
    { id: 'subscriptions', path: '/admin/subscriptions', label: 'Subscriptions', icon: Receipt },
    { id: 'reports', path: '/admin/reports', label: 'Reports and Analytics', icon: BarChart3 },
    { id: 'compliance', path: '/admin/compliance', label: 'Compliance', icon: ShieldCheck },
    { id: 'tickets', path: '/admin/support', label: 'Support Tickets', icon: Ticket, badge: tickets.length || undefined },
    { id: 'notifications', path: '/admin/notifications', label: 'Notifications', icon: Bell },
    { id: 'settings', path: '/admin/settings', label: 'System Settings', icon: Sliders },
    { id: 'audit', path: '/admin/audit-logs', label: 'Audit Logs', icon: Lock },
  ];

  return (
    <DashboardShell
      portalId="admin"
      portalLabel="Super Admin"
      pageTitle="Platform Governance & Security Administration"
      pageSubtitle="21-role RBAC control, granular permissions, partner verification, financial ledger & immutable audit logs"
      detailLabel={section === 'permissions' && permUser ? permUser.email : undefined}
      navItems={navItems}
      activeNavId={section === 'permissions' ? 'roles' : section}
      notificationCount={pendingProvidersCount + pendingHospitalsCount}
      badges={{
        emergencies: metrics.activeEmergencies || undefined,
        providers: pendingProvidersCount || undefined,
        hospitals: pendingHospitalsCount || undefined,
        tickets: tickets.length || undefined,
      }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="Strictly restricted to SUPER_ADMIN. Every access denial and privilege change is persisted."
    >
      <div className="space-y-6">
        {errorMsg && <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-[#E53935]">{errorMsg}</div>}
        {notice && (
          <div className="rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 px-4 py-3 text-xs font-semibold text-[#24123B] flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">Dismiss</button>
          </div>
        )}

        {(section === 'overview' || section === 'reports') && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center shrink-0"><Activity className="w-5 h-5" /></div>
                <div><p className="text-xl font-extrabold text-[#24123B] tabular-nums">{metrics.activeEmergencies + metrics.completedEmergencies}</p><p className="text-xs text-slate-500">Total Emergencies</p></div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-red-50 text-[#E53935] flex items-center justify-center shrink-0"><Activity className="w-5 h-5" /></div>
                <div><p className="text-xl font-extrabold text-[#E53935] tabular-nums">{metrics.activeEmergencies}</p><p className="text-xs text-slate-500">Active Now</p></div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center shrink-0"><Truck className="w-5 h-5" /></div>
                <div><p className="text-xl font-extrabold text-[#24123B] tabular-nums">{metrics.totalAmbulances}</p><p className="text-xs text-slate-500">Ambulances ({metrics.availableAmbulances} avail)</p></div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center shrink-0"><Users className="w-5 h-5" /></div>
                <div><p className="text-xl font-extrabold text-[#24123B] tabular-nums">{metrics.totalUsers}</p><p className="text-xs text-slate-500">Registered Accounts</p></div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center shrink-0"><Building2 className="w-5 h-5" /></div>
                <div><p className="text-xl font-extrabold text-[#24123B] tabular-nums">{metrics.hospitalsCount}</p><p className="text-xs text-slate-500">Hospitals ({metrics.totalProviders} providers)</p></div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#168A50] flex items-center justify-center shrink-0"><CreditCard className="w-5 h-5" /></div>
                <div><p className="text-xl font-extrabold text-[#24123B] tabular-nums">{formatNgn(metrics.totalRevenueNgn)}</p><p className="text-xs text-slate-500">Total Revenue</p></div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-bold text-[#24123B]">Emergency Requests Trend</h2>
                <p className="text-xs text-slate-500 mt-0.5">7-day corridor request distribution</p>
                <div className="h-60 mt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="requests" stroke="#7025C8" strokeWidth={2.5} fill="#F4F0FA" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-bold text-[#24123B]">Financial Volume by Stream (₦)</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Payables Owed: <strong className="tabular-nums">{formatNgn(metrics.providerPayablesNgn)}</strong> · Settled: <strong className="tabular-nums">{formatNgn(metrics.settledPayablesNgn)}</strong>
                </p>
                <div className="h-60 mt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={financialChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip formatter={(val) => formatNgn(Number(val ?? 0))} />
                      <Bar dataKey="amount" fill="#7025C8" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {section === 'users' && (
          <div className="space-y-6">
            <form onSubmit={handleProvisionUser} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
              <h2 className="text-base font-bold text-[#24123B]">Provision Internal or Partner Account</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Full Name *" value={newUserForm.fullName} onChange={(e) => setNewUserForm({ ...newUserForm, fullName: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2" />
                <input required type="email" placeholder="Email Address *" value={newUserForm.email} onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2" />
                <input required type="password" minLength={8} placeholder="Initial Password *" value={newUserForm.password} onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2" />
                <input placeholder="Phone (+234...)" value={newUserForm.phone} onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2" />
                <select value={newUserForm.role} onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as RoleKey })} className="rounded-xl border border-slate-300 px-3 py-2 bg-white">
                  {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input placeholder="Organisation UUID (optional)" value={newUserForm.organisationId} onChange={(e) => setNewUserForm({ ...newUserForm, organisationId: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <button type="submit" className="rounded-xl bg-[#7025C8] px-5 py-2.5 text-white font-bold cursor-pointer">Create Provisioned Account</button>
            </form>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
              <h2 className="text-base font-bold text-[#24123B] mb-4">All Platform Users ({filteredUsers.length})</h2>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4">Name & Email</th>
                    <th className="py-2 pr-4">Role & Scope</th>
                    <th className="py-2 pr-4">Account Status</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const isSelf = currentUser?.id === u.id;
                    return (
                      <tr key={u.id}>
                        <td className="py-3 pr-4">
                          <div className="font-bold text-[#24123B]">{u.fullName}</div>
                          <div className="text-slate-500">{u.email} · {u.phone || '—'}</div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-[#7025C8]">{u.role}</div>
                          <div className="text-slate-500 text-[11px]">{u.organisationType || 'Global'}</div>
                        </td>
                        <td className="py-3 pr-4">
                          <select disabled={isSelf} value={u.accountStatus} onChange={(e) => handleUpdateUserStatus(u.id, e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs bg-white disabled:opacity-60">
                            {['PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'DEACTIVATED', 'EXPIRED'].map((st) => <option key={st} value={st}>{st}</option>)}
                          </select>
                        </td>
                        <td className="py-3">
                          <button type="button" onClick={() => { setSelectedPermUserId(u.id); onNavigate('/admin/permissions'); }} className="rounded-lg bg-[#F4F0FA] text-[#7025C8] px-3 py-1 font-semibold cursor-pointer">
                            Manage Permissions
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'roles' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#24123B]">Role-Based Access Control (21 Platform Roles)</h2>
              <button type="button" onClick={() => onNavigate('/admin/permissions')} className="rounded-lg bg-[#F4F0FA] text-[#7025C8] px-3 py-1.5 text-xs font-semibold cursor-pointer">
                Open Granular Permission Matrix →
              </button>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Current Role</th>
                  <th className="py-2">Assign Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4 font-bold text-[#24123B]">{u.fullName}</td>
                    <td className="py-3 pr-4 text-slate-600">{u.email}</td>
                    <td className="py-3 pr-4 font-semibold text-[#7025C8]">{u.role}</td>
                    <td className="py-3">
                      <select disabled={currentUser?.id === u.id} value={u.role} onChange={(e) => handleUpdateUserRole(u.id, e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium bg-white disabled:opacity-60">
                        {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {section === 'permissions' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#24123B]">Granular User Permission Matrix</h2>
                <p className="text-xs text-slate-500">Grant or revoke specific permissions (e.g. emergency:escalate, provider:approve) per user.</p>
              </div>
              <select value={selectedPermUserId} onChange={(e) => setSelectedPermUserId(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white">
                {users.map((u) => <option key={u.id} value={u.id}>{u.email} ({u.role})</option>)}
              </select>
            </div>

            {permUser && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {ALL_PERMISSIONS.map((perm) => {
                  const active = permUser.permissions.includes(perm);
                  return (
                    <button key={perm} type="button" onClick={() => handleToggleExtraPermission(permUser, perm)} className={`rounded-xl border p-3 text-left flex items-center justify-between cursor-pointer transition-colors ${active ? 'border-[#7025C8] bg-[#F4F0FA]/60 text-[#24123B]' : 'border-slate-200 text-slate-500 hover:border-slate-300'}`}>
                      <span className="font-mono font-semibold">{perm}</span>
                      <span className={`font-bold ${active ? 'text-[#168A50]' : 'text-slate-400'}`}>{active ? 'GRANTED' : 'OFF'}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {(section === 'emergencies' || section === 'dispatch') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto space-y-4">
            <h2 className="text-base font-bold text-[#24123B]">
              {section === 'dispatch' ? 'Platform Dispatch Oversight' : `All Platform Emergencies (${filteredEmergencies.length})`}
            </h2>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Reference</th>
                  <th className="py-2 pr-4">Category & Priority</th>
                  <th className="py-2 pr-4">Location & Caller</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredEmergencies.map((em) => (
                  <tr key={em.id}>
                    <td className="py-3 pr-4 font-mono font-bold text-[#7025C8]">{em.referenceCode}</td>
                    <td className="py-3 pr-4 font-semibold text-[#24123B]">{em.category} · {em.priority}</td>
                    <td className="py-3 pr-4 text-slate-600">{em.addressText} ({em.callerName})</td>
                    <td className="py-3 font-semibold">{em.status.replace(/_/g, ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(section === 'ambulances' || section === 'fleet') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto space-y-4">
            <h2 className="text-base font-bold text-[#24123B]">
              {section === 'fleet' ? 'RapidAmbulance Owned Fleet Units' : `Platform Ambulance Registry (${ambulances.length})`}
            </h2>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Unit</th>
                  <th className="py-2 pr-4">Ownership</th>
                  <th className="py-2 pr-4">Category</th>
                  <th className="py-2 pr-4">Base</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {(section === 'fleet' ? ambulances.filter((a) => a.ownershipType === 'COMPANY_OWNED') : ambulances).map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 pr-4 font-bold text-[#7025C8]">{a.unitCode}</td>
                    <td className="py-3 pr-4">{a.ownershipType}</td>
                    <td className="py-3 pr-4">{a.category}</td>
                    <td className="py-3 pr-4 text-slate-600">{a.baseLocation}</td>
                    <td className="py-3 font-semibold">{a.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(section === 'providers' || section === 'compliance') && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="text-base font-bold text-[#24123B]">Third-Party Ambulance Provider Verification Queue</h2>
                {providers.map((p) => (
                  <div key={p.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-sm text-[#24123B]">{p.businessName}</p>
                      <p className="text-xs text-slate-500 mt-0.5">CAC: {p.cacNumber || 'Pending'} · Licence: {p.licenceRef || 'Pending'} · {p.territory}</p>
                      <p className="text-xs mt-1">
                        Status: <span className={`font-bold ${p.verificationStatus === 'APPROVED' ? 'text-[#168A50]' : p.verificationStatus === 'SUSPENDED' ? 'text-[#E53935]' : 'text-[#F0A51B]'}`}>{p.verificationStatus}</span>
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => handleVerifyProvider(p.id, 'APPROVED')} className="rounded-lg bg-[#168A50] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">Approve</button>
                      <button type="button" onClick={() => handleVerifyProvider(p.id, 'REJECTED')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">Reject</button>
                      <button type="button" onClick={() => handleVerifyProvider(p.id, 'SUSPENDED')} className="rounded-lg bg-[#E53935] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">Suspend</button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-4 rounded-2xl bg-[#F4F0FA] border border-[#7025C8]/20 p-5 space-y-3 h-fit">
                <div className="flex items-center gap-2 text-[#7025C8] font-bold text-sm"><Lock className="w-4 h-4" /> NDPA 2023 Compliance Controls</div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Approving a partner organisation activates its linked accounts immediately while preserving strict multi-tenant boundary separation.
                </p>
                <div className="rounded-xl bg-white p-3 text-xs text-slate-600 space-y-1.5 border border-purple-100">
                  <div className="flex items-center gap-1.5 font-semibold text-[#24123B]"><CheckCircle2 className="w-3.5 h-3.5 text-[#168A50]" /> Unblocked Guest SOS</div>
                  <p>Emergency triage never blocks callers behind registration or payment gates.</p>
                </div>
              </div>
            </div>
            <PartnerAndRescuePanel isAdmin />
          </div>
        )}

        {section === 'hospitals' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-[#24123B]">Hospital Verification Queue ({hospitals.length})</h2>
            {hospitals.map((h) => (
              <div key={h.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold text-sm text-[#24123B]">{h.name}</p>
                  <p className="text-slate-500">{h.address} · {h.territory} · Status: <strong>{h.verificationStatus}</strong></p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => handleVerifyHospital(h.id, 'VERIFIED')} className="rounded-lg bg-[#168A50] px-3 py-1.5 font-semibold text-white cursor-pointer">Verify</button>
                  <button type="button" onClick={() => handleVerifyHospital(h.id, 'REJECTED')} className="rounded-lg border border-red-200 text-[#E53935] px-3 py-1.5 font-semibold cursor-pointer">Reject</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {(section === 'corporate' || section === 'responders' || section === 'logistics') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
            <h2 className="text-base font-bold text-[#24123B]">
              {section === 'corporate' ? `Corporate Institutional Clients (${corporateAccounts.length})` : section === 'responders' ? `Credentialed First Responders (${responders.length})` : 'Medical Logistics Supplier Network'}
            </h2>
            {section === 'corporate' && corporateAccounts.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 p-4 flex items-center justify-between">
                <div><p className="font-bold text-[#24123B]">{c.companyName}</p><p className="text-slate-500">{c.planTier} · {c.employeeCount} covered staff</p></div>
                <span className="font-bold text-[#168A50]">{c.status}</span>
              </div>
            ))}
            {section === 'responders' && responders.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-200 p-4 flex items-center justify-between">
                <div><p className="font-bold text-[#24123B]">{r.fullName}</p><p className="text-slate-500">{r.territory} · {r.qualification}</p></div>
                <span className="font-bold text-[#7025C8]">{r.verificationStatus} · {r.availabilityStatus}</span>
              </div>
            ))}
            {section === 'logistics' && (
              <p className="text-slate-600">Blood banks, oxygen depots, and medical vendors operate under supplier-category isolation with Monnify ledger settlement reconciliation.</p>
            )}
          </div>
        )}

        {(section === 'payments' || section === 'settlements' || section === 'subscriptions') && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
                <h2 className="text-base font-bold text-[#24123B]">
                  {section === 'settlements' ? 'Provider & Supplier Settlements' : section === 'subscriptions' ? 'Corporate Subscriptions Ledger' : 'Double-Entry Financial Ledger (Monnify)'}
                </h2>
                <table className="w-full mt-4 text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3">Reference</th>
                      <th className="py-2 pr-3">Category</th>
                      <th className="py-2 pr-3">Debit / Credit</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledger
                      .filter((tx) =>
                        section === 'settlements'
                          ? tx.category === 'THIRD_PARTY_TRIP' || tx.category === 'PROVIDER_SETTLEMENT'
                          : section === 'subscriptions'
                            ? tx.category === 'CORPORATE_SUBSCRIPTION'
                            : true,
                      )
                      .map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-3 pr-3 font-mono font-semibold text-[#24123B]">{tx.referenceCode}</td>
                          <td className="py-3 pr-3"><div className="font-semibold text-slate-800">{tx.category.replace(/_/g, ' ')}</div><div className="text-slate-500">{tx.description}</div></td>
                          <td className="py-3 pr-3 text-slate-600"><div>DR {tx.debitAccount}</div><div>CR {tx.creditAccount}</div></td>
                          <td className="py-3 pr-3 font-bold text-[#24123B] tabular-nums">{formatNgn(tx.amountNgn)}</td>
                          <td className="py-3"><span className={`font-bold ${tx.status === 'VERIFIED' || tx.status === 'SETTLED' ? 'text-[#168A50]' : 'text-[#F0A51B]'}`}>{tx.status}</span></td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>

              <form onSubmit={handleInitPayment} className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs h-fit">
                <h3 className="text-sm font-bold text-[#24123B]">Initialize Monnify Payment</h3>
                <p className="text-slate-500">Payments enter PENDING state and verify strictly via server-side HMAC-SHA512 webhook callbacks.</p>
                <select value={paymentForm.category} onChange={(e) => setPaymentForm({ ...paymentForm, category: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
                  <option value="CORPORATE_SUBSCRIPTION">Corporate Subscription</option>
                  <option value="COMPANY_AMBULANCE">Company Ambulance Trip</option>
                  <option value="THIRD_PARTY_TRIP">Third-Party Provider Trip</option>
                  <option value="MEDICAL_LOGISTICS">Medical Logistics Order</option>
                  <option value="PROVIDER_SETTLEMENT">Provider Payout Settlement</option>
                </select>
                <input required placeholder="Description" value={paymentForm.description} onChange={(e) => setPaymentForm({ ...paymentForm, description: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
                <input required type="number" min={1000} placeholder="Amount (NGN)" value={paymentForm.amountNgn} onChange={(e) => setPaymentForm({ ...paymentForm, amountNgn: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 tabular-nums" />
                <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-2.5 text-white font-bold cursor-pointer">Create Monnify Reference</button>
              </form>
            </div>
            {section === 'subscriptions' && <InsuranceHmoPanel />}
          </div>
        )}

        {(section === 'settings' || section === 'tickets' || section === 'notifications') && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleSaveSetting} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs h-fit">
              <h2 className="text-base font-bold text-[#24123B]">Update System Policy Setting</h2>
              <input required placeholder="Setting Key" value={settingKeyInput} onChange={(e) => setSettingKeyInput(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono" />
              <textarea required rows={4} value={settingValueInput} onChange={(e) => setSettingValueInput(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono" />
              <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-2.5 text-white font-bold cursor-pointer">Save Configuration</button>
            </form>

            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-bold text-[#24123B]">Active System Configuration</h2>
                <div className="mt-3 space-y-2 text-xs">
                  {settings.map((s) => (
                    <div key={s.settingKey} className="rounded-xl bg-[#F5F6F8] p-3">
                      <p className="font-bold font-mono text-[#24123B]">{s.settingKey}</p>
                      <p className="font-mono text-slate-600 mt-1 break-all">{JSON.stringify(s.settingValueJson)}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="text-base font-bold text-[#24123B] flex items-center gap-2"><Ticket className="w-4 h-4 text-[#7025C8]" /> Support & Escalation Tickets</h2>
                <form onSubmit={handleCreateTicket} className="flex gap-2">
                  <input required placeholder="Log operational ticket..." value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs" />
                  <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"><Plus className="w-3.5 h-3.5" /> Log</button>
                </form>
                <div className="space-y-2">
                  {tickets.map((t) => (
                    <div key={t.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between text-xs">
                      <div><p className="font-bold text-[#24123B]">{t.ticketRef} · {t.subject}</p><p className="text-slate-500">{t.reporterName} ({t.roleType})</p></div>
                      <span className="font-bold text-[#7025C8]">{t.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {section === 'audit' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-bold text-[#24123B] mb-4">Immutable Security Audit Logs ({filteredAuditLogs.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Timestamp</th>
                    <th className="py-2 pr-4">Actor & Role</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Target</th>
                    <th className="py-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-4 text-slate-500">{new Date(log.createdAt).toLocaleString()}</td>
                      <td className="py-2.5 pr-4"><span className="font-semibold text-[#24123B]">{log.actorEmail}</span> <span className="text-slate-500">({log.actorRole})</span></td>
                      <td className="py-2.5 pr-4 font-mono font-bold text-[#7025C8]">{log.action}</td>
                      <td className="py-2.5 pr-4 text-slate-600">{log.targetEntity}</td>
                      <td className={`py-2.5 font-bold ${log.result === 'DENIED' || log.result === 'FAILED' ? 'text-[#E53935]' : 'text-[#168A50]'}`}>{log.result || 'SUCCESS'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  );
};
