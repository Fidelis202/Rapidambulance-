import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  BarChart3,
  Bell,
  Building2,
  Check,
  CheckSquare,
  ClipboardList,
  CreditCard,
  FileCheck2,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  Plus,
  Settings,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { RapidIDScanner } from './ecosystem/RapidIDScanner.tsx';
import { PatientHandoverPanel } from './ecosystem/PatientHandoverPanel.tsx';
import { DriverTrackingPanel } from './tracking/DriverTrackingPanel.tsx';
import { GpsDeviceRegistryPanel } from './tracking/GpsDeviceRegistryPanel.tsx';
import {
  formatNgn,
  type AmbulanceRecord,
  type EmergencyRequest,
  type ProviderRecord,
} from '../types/rapid.ts';

interface AssignmentItem {
  id: string;
  emergencyId: string;
  ambulanceId: string;
  status: string;
  matchScore: number;
  assignedAt: string;
  emergency: EmergencyRequest | null;
}

interface CrewItem {
  id: string;
  fullName: string;
  roleType: string;
  licenceNumber: string;
  qualificationSummary: string;
  dutyStatus: string;
  verificationStatus: string;
  ownershipType: string;
  phone: string;
  rating: number;
}

interface ProviderEarningsPayload {
  providerId: string;
  businessName: string;
  totalEarningsNgn: string;
  bankName: string;
  accountNumberMasked: string;
  settlements: Array<{
    id: string;
    referenceCode: string;
    description: string;
    amountNgn: string;
    status: string;
    createdAt: string;
  }>;
}

interface ProviderPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type ProviderSection =
  | 'overview'
  | 'organisation'
  | 'fleet'
  | 'crew'
  | 'assignments'
  | 'availability'
  | 'areas'
  | 'documents'
  | 'earnings'
  | 'settlements'
  | 'reports'
  | 'notifications'
  | 'support'
  | 'settings';

export const ProviderPortal: React.FC<ProviderPortalProps> = ({ pathname, onNavigate }) => {
  const { user } = useAuth();
  const { portalSearchQuery } = useNavigation();
  const perms = user?.permissions ?? [];
  const canReadFinance = perms.includes('finance:read_own');
  const canManageAmbulances = perms.includes('ambulance:manage_organisation');
  const canManageCrew = perms.includes('crew:manage_organisation');
  const canUpdateStatus = perms.includes('emergency:update_status');

  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/provider/dashboard';
  const section: ProviderSection = cleanPath.startsWith('/provider/organisation')
    ? 'organisation'
    : cleanPath.startsWith('/provider/assignments')
      ? 'assignments'
      : cleanPath.startsWith('/provider/ambulances')
        ? 'fleet'
        : cleanPath.startsWith('/provider/availability')
          ? 'availability'
          : cleanPath.startsWith('/provider/service-areas')
            ? 'areas'
            : cleanPath.startsWith('/provider/crew')
              ? 'crew'
              : cleanPath.startsWith('/provider/compliance')
                ? 'documents'
                : cleanPath.startsWith('/provider/settlements') && canReadFinance
                  ? 'settlements'
                  : cleanPath.startsWith('/provider/earnings') && canReadFinance
                    ? 'earnings'
                    : cleanPath.startsWith('/provider/reports')
                      ? 'reports'
                      : cleanPath.startsWith('/provider/notifications')
                        ? 'notifications'
                        : cleanPath.startsWith('/provider/support')
                          ? 'support'
                          : cleanPath.startsWith('/provider/settings')
                            ? 'settings'
                            : 'overview';

  const [providers, setProviders] = useState<ProviderRecord[]>([]);
  const [ambulances, setAmbulances] = useState<AmbulanceRecord[]>([]);
  const [crew, setCrew] = useState<CrewItem[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [earningsData, setEarningsData] = useState<ProviderEarningsPayload | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<AmbulanceRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showAmbForm, setShowAmbForm] = useState(false);
  const [ambForm, setAmbForm] = useState({
    unitCode: '',
    registrationNumber: '',
    makeModel: '',
    category: 'ALS',
    baseLocation: '',
    equipmentSummary: '',
  });

  const [showCrewForm, setShowCrewForm] = useState(false);
  const [crewForm, setCrewForm] = useState({
    fullName: '',
    roleType: 'PARAMEDIC',
    licenceNumber: '',
    qualificationSummary: 'ACLS / Trauma Support',
    phone: '',
    ambulanceId: '',
  });

  const loadData = useCallback(async () => {
    try {
      const requests: Array<Promise<Response>> = [authFetch('/api/v1/provider/dashboard')];
      if (canReadFinance) {
        requests.push(authFetch('/api/v1/provider/earnings'));
      }
      const [provRes, earnRes] = await Promise.all(requests);
      const provData = await provRes.json();
      if (!provRes.ok) {
        setErrorMsg(provData.error || 'Could not load organisation dashboard.');
        return;
      }
      setErrorMsg(null);
      setProviders(provData.providers ?? []);
      setAssignments(provData.assignments ?? []);
      setAmbulances(provData.ambulances ?? []);
      setCrew(provData.crew ?? []);

      if (earnRes && earnRes.ok) {
        setEarningsData(await earnRes.json());
      }
    } catch {
      setErrorMsg('Failed to connect to provider portal service.');
    } finally {
      setLoading(false);
    }
  }, [canReadFinance]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAssignmentDecision = async (id: string, action: 'accept' | 'reject') => {
    if (!canUpdateStatus) return;
    const res = await authFetch(`/api/v1/assignments/${id}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ reason: action === 'reject' ? 'Unit currently completing handover' : '' }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(
        action === 'accept'
          ? 'Assignment accepted — ambulance status updated to En Route.'
          : 'Assignment rejected — emergency returned immediately to dispatch queue.',
      );
      loadData();
    } else {
      setNotice(data.error || 'Could not process assignment action.');
    }
  };

  const handleAdvanceStatus = async (emergencyId: string, nextStatus: string) => {
    if (!canUpdateStatus) return;
    const res = await authFetch(`/api/v1/assignments/${emergencyId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Trip status updated to ${nextStatus.replace(/_/g, ' ')}.`);
      loadData();
    } else {
      setNotice(data.error || 'Could not update trip stage.');
    }
  };

  const handleUnitAvailability = async (id: string, status: string) => {
    const res = await authFetch(`/api/v1/ambulances/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Ambulance status updated to ${status}.`);
      loadData();
    } else {
      setNotice(data.error || 'Could not update unit availability.');
    }
  };

  const handleRegisterAmbulance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAmbulances) return;
    const res = await authFetch('/api/v1/ambulances', {
      method: 'POST',
      body: JSON.stringify(ambForm),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Partner ambulance ${data.ambulance.unitCode} registered for your organisation.`);
      setShowAmbForm(false);
      setAmbForm({
        unitCode: '',
        registrationNumber: '',
        makeModel: '',
        category: 'ALS',
        baseLocation: '',
        equipmentSummary: '',
      });
      loadData();
    } else {
      setNotice(data.error || 'Failed to register partner ambulance.');
    }
  };

  const handleRegisterCrew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCrew) return;
    const res = await authFetch('/api/v1/crew', {
      method: 'POST',
      body: JSON.stringify({
        ...crewForm,
        ambulanceId: crewForm.ambulanceId || null,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice('Medical crew member added to your organisation roster.');
      setShowCrewForm(false);
      setCrewForm({
        fullName: '',
        roleType: 'PARAMEDIC',
        licenceNumber: '',
        qualificationSummary: 'ACLS / Trauma Support',
        phone: '',
        ambulanceId: '',
      });
      loadData();
    } else {
      setNotice(data.error || 'Could not add crew member.');
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredAmbulances = useMemo(
    () =>
      q
        ? ambulances.filter((a) =>
            `${a.unitCode} ${a.makeModel} ${a.registrationNumber} ${a.baseLocation}`.toLowerCase().includes(q),
          )
        : ambulances,
    [ambulances, q],
  );
  const filteredCrew = useMemo(
    () => (q ? crew.filter((c) => `${c.fullName} ${c.roleType} ${c.licenceNumber}`.toLowerCase().includes(q)) : crew),
    [crew, q],
  );
  const filteredAssignments = useMemo(
    () =>
      q
        ? assignments.filter((a) =>
            `${a.emergency?.referenceCode || ''} ${a.emergency?.category || ''} ${a.emergency?.addressText || ''}`
              .toLowerCase()
              .includes(q),
          )
        : assignments,
    [assignments, q],
  );

  const primaryProvider = providers[0] ?? null;
  const availCount = ambulances.filter((a) => a.status === 'AVAILABLE').length;
  const tripCount = ambulances.filter((a) => !['AVAILABLE', 'MAINTENANCE', 'OFFLINE', 'SUSPENDED'].includes(a.status)).length;
  const maintCount = ambulances.filter((a) => ['MAINTENANCE', 'OFFLINE', 'SUSPENDED'].includes(a.status)).length;
  const pendingAssigns = assignments.filter((a) => a.status === 'PENDING_RESPONSE').length;

  const pieData = [
    { name: 'Available', value: availCount, color: '#168A50' },
    { name: 'On Trip', value: tripCount, color: '#7025C8' },
    { name: 'Maintenance', value: maintCount, color: '#94A3B8' },
  ].filter((d) => d.value > 0);

  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/provider/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'organisation', path: '/provider/organisation', label: 'My Organisation', icon: Building2 },
    { id: 'fleet', path: '/provider/ambulances', label: 'Ambulances', icon: Truck },
    ...(canManageCrew ? [{ id: 'crew', path: '/provider/crew', label: 'Crew Management', icon: Users }] : []),
    { id: 'assignments', path: '/provider/assignments', label: 'Assignments', icon: ClipboardList, badge: pendingAssigns || undefined },
    { id: 'availability', path: '/provider/availability', label: 'Availability', icon: CheckSquare },
    { id: 'areas', path: '/provider/service-areas', label: 'Service Areas', icon: MapPin },
    { id: 'documents', path: '/provider/compliance', label: 'Verification Documents', icon: FileCheck2 },
    ...(canReadFinance ? [{ id: 'earnings', path: '/provider/earnings', label: 'Earnings', icon: Wallet }] : []),
    ...(canReadFinance ? [{ id: 'settlements', path: '/provider/settlements', label: 'Settlements', icon: CreditCard }] : []),
    { id: 'reports', path: '/provider/reports', label: 'Performance Reports', icon: BarChart3 },
    { id: 'notifications', path: '/provider/notifications', label: 'Notifications', icon: Bell, badge: pendingAssigns || undefined },
    { id: 'support', path: '/provider/support', label: 'Support', icon: LifeBuoy },
    { id: 'settings', path: '/provider/settings', label: 'Settings', icon: Settings },
  ];

  const renderAssignmentButtons = (a: AssignmentItem) => {
    if (!canUpdateStatus) return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {a.status === 'PENDING_RESPONSE' && (
          <>
            <button type="button" onClick={() => handleAssignmentDecision(a.id, 'accept')} className="inline-flex items-center gap-1 rounded-lg bg-[#168A50] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">
              <Check className="w-3.5 h-3.5" /> Accept
            </button>
            <button type="button" onClick={() => handleAssignmentDecision(a.id, 'reject')} className="inline-flex items-center gap-1 rounded-lg bg-red-50 text-[#E53935] px-3 py-1.5 text-xs font-semibold cursor-pointer">
              <X className="w-3.5 h-3.5" /> Reject
            </button>
          </>
        )}
        {a.emergency?.status === 'EN_ROUTE_TO_PATIENT' && (
          <button type="button" onClick={() => handleAdvanceStatus(a.emergency!.id, 'ARRIVED_AT_SCENE')} className="rounded-lg bg-[#7025C8] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">Arrived at Scene</button>
        )}
        {a.emergency?.status === 'ARRIVED_AT_SCENE' && (
          <button type="button" onClick={() => handleAdvanceStatus(a.emergency!.id, 'PATIENT_ONBOARD')} className="rounded-lg bg-[#7025C8] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">Patient Onboard</button>
        )}
        {a.emergency?.status === 'PATIENT_ONBOARD' && (
          <button type="button" onClick={() => handleAdvanceStatus(a.emergency!.id, 'EN_ROUTE_TO_HOSPITAL')} className="rounded-lg bg-[#7025C8] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">En Route to Hospital</button>
        )}
        {a.emergency?.status === 'EN_ROUTE_TO_HOSPITAL' && (
          <button type="button" onClick={() => handleAdvanceStatus(a.emergency!.id, 'ARRIVED_AT_HOSPITAL')} className="rounded-lg bg-[#168A50] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">Arrived at Hospital</button>
        )}
      </div>
    );
  };

  return (
    <DashboardShell
      portalId="provider"
      portalLabel="Provider Portal"
      pageTitle={primaryProvider ? primaryProvider.businessName : 'Partner Operator Portal'}
      pageSubtitle="Organisation-isolated ambulance assignments, crew roster, and payout records"
      detailLabel={section === 'fleet' && selectedUnit ? selectedUnit.unitCode : undefined}
      navItems={navItems}
      activeNavId={section}
      notificationCount={pendingAssigns}
      badges={{ assignments: pendingAssigns || undefined, notifications: pendingAssigns || undefined }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="Strictly scoped to your verified provider organisation. Cross-provider records are blocked server-side."
    >
      <div className="space-y-6">
        {errorMsg && <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-[#E53935]">{errorMsg}</div>}
        {notice && (
          <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/25 px-4 py-3 text-xs font-semibold text-[#168A50] flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">Dismiss</button>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Loading partner operator dashboard...
          </div>
        ) : (
          <>
            {section === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-7 rounded-2xl bg-gradient-to-r from-[#5619A3] to-[#7025C8] text-white p-6 flex flex-col justify-between shadow-sm">
                    <div className="grid grid-cols-2 gap-6">
                      <div>
                        <p className="text-xs text-purple-100 font-medium">Assigned Dispatches</p>
                        <p className="text-4xl font-extrabold tabular-nums mt-1.5">{assignments.length}</p>
                      </div>
                      <div>
                        <p className="text-xs text-purple-100 font-medium">{canReadFinance ? 'Verified Organisation Earnings' : 'Active Fleet Units'}</p>
                        <p className="text-3xl sm:text-4xl font-extrabold tabular-nums mt-1.5">
                          {canReadFinance ? formatNgn(primaryProvider?.totalEarningsNgn ?? 0) : ambulances.length}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-4 pt-5 mt-5 border-t border-white/15 text-xs">
                      <div>
                        <p className="text-purple-200">Acceptance</p>
                        <p className="text-lg font-bold tabular-nums mt-0.5">{primaryProvider?.acceptanceRate ?? 96}%</p>
                      </div>
                      <div>
                        <p className="text-purple-200">Rating</p>
                        <p className="text-lg font-bold tabular-nums mt-0.5">{primaryProvider?.rating ?? 4.8} / 5.0</p>
                      </div>
                      <div>
                        <p className="text-purple-200">Verification</p>
                        <p className="text-lg font-bold mt-0.5">{primaryProvider?.verificationStatus ?? 'APPROVED'}</p>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 flex items-center gap-4">
                    <div className="w-36 h-36 shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={pieData.length ? pieData : [{ name: 'Empty', value: 1, color: '#E2E8F0' }]} dataKey="value" nameKey="name" innerRadius={42} outerRadius={62} paddingAngle={3}>
                            {(pieData.length ? pieData : [{ name: 'Empty', value: 1, color: '#E2E8F0' }]).map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-2 text-xs flex-1">
                      <h2 className="text-sm font-bold text-[#24123B]">Organisation Fleet Status</h2>
                      <div className="space-y-1 tabular-nums text-slate-600">
                        <div className="flex justify-between"><span>Available Units</span><strong className="text-[#168A50]">{availCount}</strong></div>
                        <div className="flex justify-between"><span>On Active Trip</span><strong className="text-[#7025C8]">{tripCount}</strong></div>
                        <div className="flex justify-between"><span>Maintenance / Offline</span><strong className="text-slate-800">{maintCount}</strong></div>
                      </div>
                      <button type="button" onClick={() => onNavigate('/provider/ambulances')} className="text-xs font-semibold text-[#7025C8] hover:underline pt-1 cursor-pointer">
                        View Organisation Units →
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#24123B]">Assigned Emergencies</h2>
                    <button type="button" onClick={() => onNavigate('/provider/assignments')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">View All Assignments →</button>
                  </div>
                  {assignments.length === 0 ? (
                    <p className="text-xs text-slate-500">No assignments dispatched to your organisation yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {assignments.slice(0, 5).map((a) => (
                        <div key={a.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="text-xs">
                            <p className="font-bold text-[#24123B]">{a.emergency?.referenceCode || 'Emergency'} · {a.emergency?.category || 'Medical Dispatch'}</p>
                            <p className="text-slate-600 mt-0.5">{a.emergency?.addressText}</p>
                            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">Assignment: {a.status} · Stage: {a.emergency?.status.replace(/_/g, ' ')}</p>
                          </div>
                          {renderAssignmentButtons(a)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {section === 'assignments' && (
              <div className="space-y-5">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <h2 className="text-base font-bold text-[#24123B]">Organisation Dispatch Assignments ({filteredAssignments.length})</h2>
                  {filteredAssignments.length === 0 ? (
                    <p className="text-xs text-slate-500">No matching assignments queued for your organisation.</p>
                  ) : (
                    <div className="space-y-3">
                      {filteredAssignments.map((a) => (
                        <div key={a.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="text-xs">
                            <p className="font-bold text-[#24123B]">{a.emergency?.referenceCode} · {a.emergency?.category} ({a.emergency?.priority})</p>
                            <p className="text-slate-600 mt-0.5">{a.emergency?.addressText}</p>
                            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">Score: {a.matchScore}% · Assignment: {a.status} · Stage: {a.emergency?.status.replace(/_/g, ' ')}</p>
                          </div>
                          {renderAssignmentButtons(a)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <RapidIDScanner />
                <PatientHandoverPanel mode="crew" />
              </div>
            )}

            {(section === 'fleet' || section === 'availability') && (
              <div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#24123B]">
                    {section === 'availability' ? `Unit Live Availability (${filteredAmbulances.length})` : `Registered Organisation Ambulances (${filteredAmbulances.length})`}
                  </h2>
                  {canManageAmbulances && (
                    <button type="button" onClick={() => setShowAmbForm(!showAmbForm)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
                      <Plus className="w-3.5 h-3.5" /> Register Unit
                    </button>
                  )}
                </div>

                {showAmbForm && canManageAmbulances && (
                  <form onSubmit={handleRegisterAmbulance} className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <input required placeholder="Unit Code (e.g. PR-205)" value={ambForm.unitCode} onChange={(e) => setAmbForm({ ...ambForm, unitCode: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input required placeholder="Reg Number" value={ambForm.registrationNumber} onChange={(e) => setAmbForm({ ...ambForm, registrationNumber: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input required placeholder="Make & Model" value={ambForm.makeModel} onChange={(e) => setAmbForm({ ...ambForm, makeModel: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <select value={ambForm.category} onChange={(e) => setAmbForm({ ...ambForm, category: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <option value="BLS">BLS</option>
                      <option value="ALS">ALS</option>
                      <option value="NEONATAL">Neonatal</option>
                      <option value="MATERNITY">Maternity</option>
                      <option value="SPECIAL_TRANSPORT">Special Transport</option>
                    </select>
                    <input required placeholder="Base Station" value={ambForm.baseLocation} onChange={(e) => setAmbForm({ ...ambForm, baseLocation: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input placeholder="Equipment Summary" value={ambForm.equipmentSummary} onChange={(e) => setAmbForm({ ...ambForm, equipmentSummary: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <button type="button" onClick={() => setShowAmbForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white cursor-pointer">Cancel</button>
                      <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#7025C8] text-white font-semibold cursor-pointer">Save Unit</button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 pr-4">Unit</th>
                        <th className="py-2.5 pr-4">Category</th>
                        <th className="py-2.5 pr-4">Vehicle & Plate</th>
                        <th className="py-2.5 pr-4">Base</th>
                        <th className="py-2.5 pr-4">Equipment</th>
                        <th className="py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {filteredAmbulances.map((a) => (
                        <tr key={a.id} onClick={() => setSelectedUnit(a)} className="cursor-pointer hover:bg-[#F4F0FA]/30">
                          <td className="py-3 pr-4 font-bold text-[#7025C8]">{a.unitCode}</td>
                          <td className="py-3 pr-4 font-semibold">{a.category}</td>
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-[#24123B]">{a.makeModel}</p>
                            <p className="text-[11px] text-slate-500">{a.registrationNumber}</p>
                          </td>
                          <td className="py-3 pr-4 text-slate-600">{a.baseLocation}</td>
                          <td className="py-3 pr-4 text-slate-600">{a.equipmentSummary}</td>
                          <td className="py-3">
                            {canManageAmbulances ? (
                              <select
                                value={a.status}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => handleUnitAvailability(a.id, e.target.value)}
                                className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold bg-white"
                              >
                                <option value="AVAILABLE">AVAILABLE</option>
                                <option value="MAINTENANCE">MAINTENANCE</option>
                                <option value="OFFLINE">OFFLINE</option>
                                <option value="EN_ROUTE">EN_ROUTE</option>
                              </select>
                            ) : (
                              <span className="font-semibold">{a.status.replace(/_/g, ' ')}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {section === 'availability' && (
                <div className="space-y-5 mt-5">
                  <DriverTrackingPanel ambulances={filteredAmbulances} onLocationSent={loadData} />
                  <GpsDeviceRegistryPanel
                    ambulances={filteredAmbulances}
                    canManageDevices={canManageAmbulances}
                  />
                </div>
              )}
              </div>
            )}

            {section === 'crew' && canManageCrew && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#24123B]">Assigned Crew Roster ({filteredCrew.length})</h2>
                  <button type="button" onClick={() => setShowCrewForm(!showCrewForm)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
                    <Plus className="w-3.5 h-3.5" /> Add Crew
                  </button>
                </div>

                {showCrewForm && (
                  <form onSubmit={handleRegisterCrew} className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <input required placeholder="Full Name" value={crewForm.fullName} onChange={(e) => setCrewForm({ ...crewForm, fullName: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <select value={crewForm.roleType} onChange={(e) => setCrewForm({ ...crewForm, roleType: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <option value="PARAMEDIC">Paramedic</option>
                      <option value="NURSE">Emergency Nurse</option>
                      <option value="DOCTOR">Medical Officer</option>
                      <option value="DRIVER">Ambulance Driver</option>
                    </select>
                    <input required placeholder="Licence Ref" value={crewForm.licenceNumber} onChange={(e) => setCrewForm({ ...crewForm, licenceNumber: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input required placeholder="Phone (+234...)" value={crewForm.phone} onChange={(e) => setCrewForm({ ...crewForm, phone: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <select value={crewForm.ambulanceId} onChange={(e) => setCrewForm({ ...crewForm, ambulanceId: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <option value="">Unassigned / Float</option>
                      {ambulances.map((a) => <option key={a.id} value={a.id}>{a.unitCode}</option>)}
                    </select>
                    <input placeholder="Qualification" value={crewForm.qualificationSummary} onChange={(e) => setCrewForm({ ...crewForm, qualificationSummary: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <button type="button" onClick={() => setShowCrewForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white cursor-pointer">Cancel</button>
                      <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#7025C8] text-white font-semibold cursor-pointer">Save Crew</button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredCrew.map((c) => (
                    <div key={c.id} className="rounded-xl border border-slate-200 p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between font-bold text-sm text-[#24123B]">
                        <span>{c.fullName}</span>
                        <span className="text-xs text-[#168A50]">{c.verificationStatus}</span>
                      </div>
                      <p className="text-slate-600">{c.roleType} · {c.licenceNumber}</p>
                      <p className="text-slate-500">{c.qualificationSummary} · {c.phone}</p>
                      <p className="text-slate-700 font-semibold pt-1 tabular-nums">Duty: {c.dutyStatus} · Rating {c.rating}★</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(section === 'earnings' || section === 'settlements') && canReadFinance && (
              <div className="space-y-5">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <h2 className="text-base font-bold text-[#24123B]">
                    {section === 'settlements' ? 'Monnify Settlement Ledger' : 'Organisation Payout & Monnify Settlement Summary'}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div className="rounded-xl bg-[#F4F0FA] p-4">
                      <p className="text-slate-500">Total Verified Earnings</p>
                      <p className="text-2xl font-extrabold text-[#7025C8] tabular-nums mt-1">{formatNgn(earningsData?.totalEarningsNgn ?? primaryProvider?.totalEarningsNgn ?? 0)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-slate-500">Settlement Bank</p>
                      <p className="text-base font-bold text-[#24123B] mt-1">{earningsData?.bankName || primaryProvider?.bankName || 'Pending KYC'}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-slate-500">Account Reference</p>
                      <p className="text-base font-mono font-bold text-[#24123B] mt-1">{earningsData?.accountNumberMasked || primaryProvider?.accountNumberMasked || '—'}</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
                  <h3 className="text-sm font-bold text-[#24123B] mb-3">Settlement Ledger</h3>
                  {(!earningsData?.settlements || earningsData.settlements.length === 0) ? (
                    <p className="text-xs text-slate-500">No settlement entries recorded yet for this provider.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Reference</th>
                          <th className="py-2 pr-4">Description</th>
                          <th className="py-2 pr-4">Amount</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {earningsData.settlements.map((s) => (
                          <tr key={s.id}>
                            <td className="py-3 pr-4 font-mono font-bold text-[#7025C8]">{s.referenceCode}</td>
                            <td className="py-3 pr-4 text-slate-700">{s.description}</td>
                            <td className="py-3 pr-4 font-bold text-[#24123B]">{formatNgn(s.amountNgn)}</td>
                            <td className="py-3 font-semibold text-[#168A50]">{s.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {(section === 'organisation' || section === 'documents' || section === 'areas' || section === 'settings') && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <h2 className="text-base font-bold text-[#24123B]">
                  {section === 'areas'
                    ? 'Coverage Corridor & Base Stations'
                    : section === 'documents'
                      ? 'Verification Documents & Licences'
                      : section === 'settings'
                        ? 'Provider Account & Dispatch Preferences'
                        : 'Organisation Profile'}
                </h2>
                {primaryProvider ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="rounded-xl border border-slate-200 p-4 space-y-1">
                      <p className="text-slate-500">Registered Business Name</p>
                      <p className="font-bold text-sm text-[#24123B]">{primaryProvider.businessName}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-4 space-y-1">
                      <p className="text-slate-500">Verification Status (Platform Admin Controlled)</p>
                      <p className="font-bold text-sm text-[#168A50]">{primaryProvider.verificationStatus}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-4 space-y-1">
                      <p className="text-slate-500">CAC Registration Number</p>
                      <p className="font-semibold text-[#24123B]">{primaryProvider.cacNumber || 'Pending Verification'}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-4 space-y-1">
                      <p className="text-slate-500">Territory & Operational Licence</p>
                      <p className="font-semibold text-[#24123B]">{primaryProvider.territory} · {primaryProvider.licenceRef || 'Pending'} · Insurance: {primaryProvider.insuranceStatus}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No organisation profile attached to this account.</p>
                )}
              </div>
            )}

            {section === 'reports' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-slate-500">Acceptance Rate</p>
                  <p className="text-2xl font-extrabold text-[#168A50] tabular-nums mt-1">{primaryProvider?.acceptanceRate ?? 96}%</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-slate-500">Average Rating</p>
                  <p className="text-2xl font-extrabold text-[#7025C8] tabular-nums mt-1">{primaryProvider?.rating ?? 4.8} / 5.0</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-slate-500">Total Assignments</p>
                  <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{assignments.length}</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-slate-500">Active Crew Roster</p>
                  <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{crew.length}</p>
                </div>
              </div>
            )}

            {section === 'notifications' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
                <h2 className="text-base font-bold text-[#24123B]">Organisation Dispatch Notifications</h2>
                {assignments.length === 0 ? (
                  <p className="text-slate-500">No pending assignment alerts right now.</p>
                ) : (
                  assignments.map((a) => (
                    <div key={a.id} className="rounded-xl bg-[#F4F0FA]/60 border border-[#7025C8]/15 p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-[#24123B]">{a.emergency?.referenceCode || 'Dispatch'} · {a.status}</p>
                        <p className="text-slate-600 mt-0.5">{a.emergency?.category} at {a.emergency?.addressText}</p>
                      </div>
                      <button type="button" onClick={() => onNavigate('/provider/assignments')} className="text-[#7025C8] font-bold hover:underline cursor-pointer">
                        Open Assignment
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {section === 'support' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
                <h2 className="text-base font-bold text-[#24123B]">Partner Operator Help Desk</h2>
                <p className="text-slate-600">Contact RapidAmbulance Partner Operations for verification updates, payout reconciliation, or dispatch SLA support.</p>
                <p className="text-slate-700 font-semibold">Partner Verification Status: {primaryProvider?.verificationStatus || 'APPROVED'}</p>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  );
};
