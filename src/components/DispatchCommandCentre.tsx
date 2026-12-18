import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  ClipboardCheck,
  History,
  LayoutDashboard,
  Map as MapIcon,
  Radio,
  RefreshCw,
  Settings,
  ShieldAlert,
  Truck,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { useRapidSocket } from '../hooks/useSocket.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { DispatchAnalyticsPanel } from './dispatch/DispatchAnalyticsPanel.tsx';
import { DispatchContextualPanel } from './dispatch/DispatchContextualPanel.tsx';
import { DispatchKPIBar, type DispatchFilterState } from './dispatch/DispatchKPIBar.tsx';
import { DispatchMassCasualtyPanel, DispatchShiftsPanel } from './dispatch/DispatchShiftsAndMciPanel.tsx';
import { RapidDispatchMap } from './RapidMap.tsx';
import { GpsDeviceRegistryPanel } from './tracking/GpsDeviceRegistryPanel.tsx';
import type {
  AmbulanceRecord,
  DispatchOverviewKpis,
  EmergencyRequest,
  FirstResponderRecord,
  HospitalRecord,
} from '../types/rapid.ts';

interface DispatchCommandCentreProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type DispatchTab =
  | 'overview'
  | 'requests'
  | 'map'
  | 'active'
  | 'ambulances'
  | 'assignments'
  | 'hospitals'
  | 'escalations'
  | 'mci'
  | 'shifts'
  | 'history'
  | 'reports'
  | 'notifications'
  | 'profile'
  | 'settings';

export const DispatchCommandCentre: React.FC<DispatchCommandCentreProps> = ({
  pathname,
  onNavigate,
}) => {
  const { user } = useAuth();
  const { portalSearchQuery, setNavigationGuard } = useNavigation();
  const perms = user?.permissions ?? [];
  const canAssign = perms.includes('emergency:assign');
  const canEscalate = perms.includes('emergency:escalate');

  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/dispatch/dashboard';
  const activeTab: DispatchTab = cleanPath.startsWith('/dispatch/map')
    ? 'map'
    : cleanPath.startsWith('/dispatch/active')
      ? 'active'
      : cleanPath.startsWith('/dispatch/requests') || cleanPath.startsWith('/dispatch/queue')
        ? 'requests'
        : cleanPath.startsWith('/dispatch/assignments')
          ? 'assignments'
          : cleanPath.startsWith('/dispatch/ambulances')
            ? 'ambulances'
            : cleanPath.startsWith('/dispatch/hospitals')
              ? 'hospitals'
              : cleanPath.startsWith('/dispatch/escalations')
                ? 'escalations'
                : cleanPath.startsWith('/dispatch/mass-casualty')
                  ? 'mci'
                  : cleanPath.startsWith('/dispatch/shifts')
                    ? 'shifts'
                    : cleanPath.startsWith('/dispatch/history') || cleanPath.startsWith('/dispatch/incidents')
                      ? 'history'
                      : cleanPath.startsWith('/dispatch/reports')
                        ? 'reports'
                        : cleanPath.startsWith('/dispatch/notifications')
                          ? 'notifications'
                          : cleanPath.startsWith('/dispatch/profile')
                            ? 'profile'
                            : cleanPath.startsWith('/dispatch/settings')
                              ? 'settings'
                              : 'overview';

  const [queue, setQueue] = useState<EmergencyRequest[]>([]);
  const [ambulances, setAmbulances] = useState<AmbulanceRecord[]>([]);
  const [hospitals, setHospitals] = useState<HospitalRecord[]>([]);
  const [firstResponders, setFirstResponders] = useState<FirstResponderRecord[]>([]);
  const [kpis, setKpis] = useState<DispatchOverviewKpis | null>(null);
  const [filterOptions, setFilterOptions] = useState<{
    states: string[];
    lgas: string[];
    territories: string[];
    categories: string[];
    providers: Array<{ id: string; businessName: string }>;
  }>({ states: [], lgas: [], territories: [], categories: [], providers: [] });

  const [filters, setFilters] = useState<DispatchFilterState>({
    range: '30d',
    startDate: '',
    endDate: '',
    state: '',
    lga: '',
    territory: '',
    category: '',
    providerId: '',
  });

  const [queueStatusFilter, setQueueStatusFilter] = useState('ACTIVE');
  const [queuePriorityFilter, setQueuePriorityFilter] = useState('ALL');

  const [selectedEmergency, setSelectedEmergency] = useState<EmergencyRequest | null>(null);
  const [selectedAmbulance, setSelectedAmbulance] = useState<AmbulanceRecord | null>(null);
  const [selectedHospital, setSelectedHospital] = useState<HospitalRecord | null>(null);

  const [notifLogs, setNotifLogs] = useState<
    Array<{ id: string; eventType: string; channel: string; title: string; body: string; status: string; createdAt: string }>
  >([]);
  const [liveAlerts, setLiveAlerts] = useState<Array<{ id: string; severity: string; title: string; detail: string }>>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [soundAlerts, setSoundAlerts] = useState(true);
  const [autoPrioritiseCritical, setAutoPrioritiseCritical] = useState(true);

  const handleDraftDirtyChange = useCallback(
    (dirty: boolean) => {
      if (dirty && selectedEmergency) {
        setNavigationGuard(
          `You have an active dispatch selection for ${selectedEmergency.referenceCode} with unsaved notes or referral changes.`,
        );
      } else {
        setNavigationGuard(null);
      }
    },
    [selectedEmergency, setNavigationGuard],
  );

  const fetchDispatchData = useCallback(async () => {
    try {
      const ovParams = new URLSearchParams({ range: filters.range });
      if (filters.startDate) ovParams.set('startDate', filters.startDate);
      if (filters.endDate) ovParams.set('endDate', filters.endDate);
      if (filters.territory) ovParams.set('territory', filters.territory);
      if (filters.lga) ovParams.set('lga', filters.lga);
      if (filters.category) ovParams.set('category', filters.category);
      if (filters.providerId) ovParams.set('providerId', filters.providerId);

      const qParams = new URLSearchParams();
      if (filters.territory) qParams.set('territory', filters.territory);
      if (filters.category) qParams.set('category', filters.category);

      const [queueRes, ovRes, notifRes] = await Promise.all([
        authFetch(`/api/v1/dispatch/queue?${qParams.toString()}`),
        authFetch(`/api/v1/dispatch/overview?${ovParams.toString()}`),
        authFetch('/api/v1/dispatch/notifications'),
      ]);

      const [queueData, ovData, notifData] = await Promise.all([
        queueRes.json(),
        ovRes.json(),
        notifRes.json(),
      ]);

      if (!queueRes.ok) {
        setErrorMsg(queueData.error || 'Access denied loading dispatch queue.');
        return;
      }

      setErrorMsg(null);
      const qList: EmergencyRequest[] = queueData.queue ?? [];
      setQueue(qList);
      setAmbulances(queueData.ambulances ?? []);
      setHospitals(queueData.hospitals ?? []);
      setFirstResponders(queueData.firstResponders ?? []);

      if (ovRes.ok) {
        setKpis(ovData.kpis ?? null);
        setFilterOptions(
          ovData.filterOptions ?? { states: [], lgas: [], territories: [], categories: [], providers: [] },
        );
      }
      if (notifRes.ok) {
        setNotifLogs(notifData.logs ?? []);
        setLiveAlerts(notifData.liveAlerts ?? []);
      }

      setSelectedEmergency((prev) => {
        if (prev) {
          const updated = qList.find((item) => item.id === prev.id);
          if (updated) return updated;
        }
        return qList[0] ?? null;
      });
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchDispatchData();
  }, [fetchDispatchData]);

  const { isConnected } = useRapidSocket('dispatch', undefined, () => {
    fetchDispatchData();
  });

  const handleEscalate = async (emId: string) => {
    if (!canEscalate) return;
    const res = await authFetch(`/api/v1/dispatch/${emId}/escalate`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Escalated by Dispatch Supervisor for immediate priority response' }),
    });
    const data = await res.json();
    if (res.ok) {
      setActionMsg('Emergency escalated to CRITICAL priority.');
      await fetchDispatchData();
    } else {
      setActionMsg(data.error || 'Escalation requires emergency:escalate permission.');
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const matchesQuery = (text: string) => (!q ? true : text.toLowerCase().includes(q));

  const activeIncidents = useMemo(
    () => queue.filter((e) => !['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(e.status)),
    [queue],
  );
  const historicalIncidents = useMemo(
    () => queue.filter((e) => ['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM', 'HANDOVER_COMPLETED'].includes(e.status)),
    [queue],
  );
  const filteredQueue = useMemo(
    () =>
      queue.filter((e) => {
        if (queueStatusFilter === 'ACTIVE' && ['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(e.status)) {
          return false;
        }
        if (queueStatusFilter !== 'ALL' && queueStatusFilter !== 'ACTIVE' && e.status !== queueStatusFilter) {
          return false;
        }
        if (queuePriorityFilter !== 'ALL' && e.priority !== queuePriorityFilter) {
          return false;
        }
        return matchesQuery(`${e.referenceCode} ${e.category} ${e.addressText} ${e.callerName} ${e.callerPhone}`);
      }),
    [queue, queueStatusFilter, queuePriorityFilter, q],
  );

  const filteredActive = useMemo(
    () =>
      activeIncidents.filter((e) =>
        matchesQuery(`${e.referenceCode} ${e.category} ${e.addressText} ${e.callerName}`),
      ),
    [activeIncidents, q],
  );
  const filteredAmbulances = useMemo(
    () =>
      ambulances.filter((a) =>
        matchesQuery(`${a.unitCode} ${a.category} ${a.baseLocation} ${a.providerName || ''}`),
      ),
    [ambulances, q],
  );
  const filteredHospitals = useMemo(
    () => hospitals.filter((h) => matchesQuery(`${h.name} ${h.territory} ${h.receivingStatus}`)),
    [hospitals, q],
  );

  const escalatedIncidents = activeIncidents.filter((e) => e.priority === 'CRITICAL' || e.status === 'ESCALATED');

  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/dispatch/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'requests', path: '/dispatch/queue', label: 'Emergency Queue', icon: AlertTriangle, badge: activeIncidents.length || undefined },
    { id: 'map', path: '/dispatch/map', label: 'Live Dispatch Map', icon: MapIcon },
    { id: 'active', path: '/dispatch/active', label: 'Active Emergencies', icon: Activity, badge: activeIncidents.length || undefined },
    { id: 'ambulances', path: '/dispatch/ambulances', label: 'Ambulance Availability', icon: Truck },
    { id: 'assignments', path: '/dispatch/assignments', label: 'Assignments', icon: ClipboardCheck },
    { id: 'hospitals', path: '/dispatch/hospitals', label: 'Hospital Coordination', icon: Building2 },
    ...(canEscalate
      ? [
          { id: 'escalations', path: '/dispatch/escalations', label: 'Escalations', icon: ShieldAlert, badge: escalatedIncidents.length || undefined },
          { id: 'mci', path: '/dispatch/mass-casualty', label: 'Mass Casualty', icon: AlertCircle, badge: kpis?.activeMassCasualtyIncidents || undefined },
        ]
      : []),
    { id: 'shifts', path: '/dispatch/shifts', label: 'Shifts & Handovers', icon: CalendarClock },
    { id: 'history', path: '/dispatch/history', label: 'Incident History', icon: History },
    { id: 'reports', path: '/dispatch/reports', label: 'Dispatch Reports', icon: BarChart3 },
    { id: 'notifications', path: '/dispatch/notifications', label: 'Notifications', icon: Bell, badge: liveAlerts.length || undefined },
    { id: 'profile', path: '/dispatch/profile', label: 'Profile', icon: UserCheck },
    { id: 'settings', path: '/dispatch/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <DashboardShell
      portalId="dispatch"
      portalLabel="Dispatch Centre"
      pageTitle="Dispatch Command Centre"
      pageSubtitle={`Live Emergency Operations · ${isConnected ? 'Socket.IO Telemetry Connected' : 'Syncing Telemetry'}`}
      detailLabel={
        (activeTab === 'assignments' || activeTab === 'escalations') && selectedEmergency
          ? selectedEmergency.referenceCode
          : undefined
      }
      navItems={navItems}
      activeNavId={activeTab}
      notificationCount={liveAlerts.length || activeIncidents.length}
      badges={{
        requests: activeIncidents.length || undefined,
        active: activeIncidents.length || undefined,
        escalations: escalatedIncidents.length || undefined,
        mci: kpis?.activeMassCasualtyIncidents || undefined,
        notifications: liveAlerts.length || undefined,
      }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="Weights: ETA 40% · Clinical 25% · Crew 15% · Equip 10% · Reliability 10%. Human approval required."
      headerAction={
        <button
          type="button"
          onClick={fetchDispatchData}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4F0FA] text-[#7025C8] px-3 py-1.5 text-xs font-semibold hover:bg-[#e8dff7] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Sync Live State
        </button>
      }
    >
      <div className="space-y-5">
        {errorMsg && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-[#E53935]">
            {errorMsg}
          </div>
        )}

        {actionMsg && (
          <div className="rounded-xl bg-[#7025C8]/10 border border-[#7025C8]/25 px-4 py-3 text-xs font-semibold text-[#24123B] flex items-center justify-between">
            <span>{actionMsg}</span>
            <button type="button" onClick={() => setActionMsg(null)} className="underline cursor-pointer">Dismiss</button>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Loading live dispatch command centre...
          </div>
        ) : (
          <>
            {activeTab === 'overview' && (
              <div className="space-y-5">
                <DispatchKPIBar
                  kpis={kpis}
                  filters={filters}
                  filterOptions={filterOptions}
                  onChangeFilters={(next) => setFilters((prev) => ({ ...prev, ...next }))}
                  onQuickFilter={(preset) => {
                    if (preset.status) setQueueStatusFilter(preset.status);
                    if (preset.priority) setQueuePriorityFilter(preset.priority);
                  }}
                />

                {/* Three-Part Enterprise Dispatch Workspace (Central Live Map & Queue + Right Contextual Panel) */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  {/* Central Live Map + Priority Emergency Queue */}
                  <div className="xl:col-span-7 space-y-5">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-bold text-[#24123B] flex items-center gap-2">
                          <Radio className="w-4 h-4 text-[#7025C8]" />
                          Live Operational Corridor Map
                        </h2>
                        <button type="button" onClick={() => onNavigate('/dispatch/map')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">
                          Full Map →
                        </button>
                      </div>
                      <RapidDispatchMap
                        emergencies={queue}
                        ambulances={ambulances}
                        hospitals={hospitals}
                        firstResponders={firstResponders}
                        selectedEmergency={selectedEmergency}
                        selectedAmbulance={selectedAmbulance}
                        selectedHospital={selectedHospital}
                        onSelectEmergency={(em) => setSelectedEmergency(em)}
                        onSelectAmbulance={(amb) => setSelectedAmbulance(amb)}
                        onSelectHospital={(hosp) => setSelectedHospital(hosp)}
                        heightClass="h-[390px]"
                      />
                    </div>

                    {/* Central Filtered Priority Emergency Queue */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-bold text-[#24123B]">
                          Priority Emergency Queue ({filteredQueue.length})
                        </h2>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <select
                            value={queueStatusFilter}
                            onChange={(e) => setQueueStatusFilter(e.target.value)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1"
                            aria-label="Queue status filter"
                          >
                            <option value="ACTIVE">Active Only</option>
                            <option value="ALL">All Requests</option>
                            <option value="AWAITING_ASSIGNMENT">Awaiting Dispatch</option>
                            <option value="ASSIGNED">Assigned (Pending)</option>
                            <option value="EN_ROUTE_TO_PATIENT">En Route</option>
                            <option value="ESCALATED">Escalated</option>
                          </select>
                          <select
                            value={queuePriorityFilter}
                            onChange={(e) => setQueuePriorityFilter(e.target.value)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1"
                            aria-label="Queue priority filter"
                          >
                            <option value="ALL">All Priorities</option>
                            <option value="CRITICAL">CRITICAL</option>
                            <option value="HIGH">HIGH</option>
                            <option value="MEDIUM">MEDIUM</option>
                            <option value="STANDARD">STANDARD</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                        {filteredQueue.length === 0 ? (
                          <p className="text-xs text-slate-500 py-4 text-center">No emergencies match current filters.</p>
                        ) : (
                          filteredQueue.map((em) => {
                            const isSel = selectedEmergency?.id === em.id;
                            const isCrit = em.priority === 'CRITICAL' || em.status === 'ESCALATED';
                            return (
                              <div
                                key={em.id}
                                onClick={() => setSelectedEmergency(em)}
                                className={`rounded-xl border p-3 transition-colors cursor-pointer ${
                                  isSel ? 'border-[#7025C8] bg-[#F4F0FA]/60' : 'border-slate-200 hover:border-[#7025C8]/40'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-mono font-bold text-[#24123B]">
                                      <span className={isCrit ? 'text-[#E53935]' : 'text-[#7025C8]'}>{em.referenceCode}</span>
                                      {' · '}
                                      {em.priority}
                                      {' · '}
                                      {em.status.replace(/_/g, ' ')}
                                    </p>
                                    <p className="text-xs font-bold text-[#24123B] mt-0.5">
                                      {em.category} ({em.patientCount} pt)
                                    </p>
                                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                      {em.addressText} · {em.callerName}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedEmergency(em);
                                    }}
                                    className="rounded-lg bg-[#7025C8] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#5c1da8] shrink-0 cursor-pointer"
                                  >
                                    {isSel ? 'Inspecting' : 'Open'}
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Contextual Command Panel */}
                  <div className="xl:col-span-5">
                    <DispatchContextualPanel
                      selectedEmergency={selectedEmergency}
                      selectedAmbulance={selectedAmbulance}
                      selectedHospital={selectedHospital}
                      hospitals={hospitals}
                      firstResponders={firstResponders}
                      canAssign={canAssign}
                      canEscalate={canEscalate}
                      onRefresh={fetchDispatchData}
                      onActionFeedback={(msg) => setActionMsg(msg)}
                      onDraftDirtyChange={handleDraftDirtyChange}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'map' && (
              <div className="space-y-5">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#24123B]">Full Corridor Live Operations Map</h2>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {activeIncidents.length} active emergencies · {ambulances.length} fleet units · {hospitals.length} hospitals
                    </span>
                  </div>
                  <RapidDispatchMap
                    emergencies={queue}
                    ambulances={ambulances}
                    hospitals={hospitals}
                    firstResponders={firstResponders}
                    selectedEmergency={selectedEmergency}
                    selectedAmbulance={selectedAmbulance}
                    selectedHospital={selectedHospital}
                    onSelectEmergency={setSelectedEmergency}
                    onSelectAmbulance={setSelectedAmbulance}
                    onSelectHospital={setSelectedHospital}
                    heightClass="h-[600px]"
                  />
                </div>
                <GpsDeviceRegistryPanel
                  ambulances={ambulances}
                  canManageDevices={canEscalate}
                  canResolveDiscrepancies={true}
                />
              </div>
            )}

            {(activeTab === 'requests' || activeTab === 'active') && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
                <h2 className="text-base font-bold text-[#24123B] mb-4">
                  {activeTab === 'active'
                    ? `Active Dispatched Emergencies (${filteredActive.length})`
                    : `Priority Emergency Queue (${filteredQueue.length})`}
                </h2>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2.5 pr-4">Ref</th>
                      <th className="py-2.5 pr-4">Priority</th>
                      <th className="py-2.5 pr-4">Category</th>
                      <th className="py-2.5 pr-4">Location & Caller</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {(activeTab === 'active' ? filteredActive : filteredQueue).map((em) => (
                      <tr key={em.id}>
                        <td className="py-3 pr-4 font-mono font-bold text-[#7025C8]">{em.referenceCode}</td>
                        <td className="py-3 pr-4 font-bold text-[#E53935]">{em.priority}</td>
                        <td className="py-3 pr-4 font-semibold text-[#24123B]">{em.category}</td>
                        <td className="py-3 pr-4 text-slate-600">{em.addressText} · {em.callerPhone}</td>
                        <td className="py-3 pr-4 font-semibold">{em.status.replace(/_/g, ' ')}</td>
                        <td className="py-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEmergency(em);
                              onNavigate('/dispatch/assignments');
                            }}
                            className="rounded-lg bg-[#7025C8] px-2.5 py-1 text-white font-semibold cursor-pointer"
                          >
                            Inspect & Match
                          </button>
                          {canEscalate && (
                            <button
                              type="button"
                              onClick={() => handleEscalate(em.id)}
                              className="rounded-lg border border-red-200 text-[#E53935] px-2.5 py-1 font-semibold cursor-pointer"
                            >
                              Escalate
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'assignments' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 max-h-[680px] overflow-y-auto">
                  <h2 className="text-sm font-bold text-[#24123B] mb-2">Select Incident Workspace</h2>
                  {filteredQueue.map((em) => (
                    <button
                      key={em.id}
                      type="button"
                      onClick={() => setSelectedEmergency(em)}
                      className={`w-full text-left rounded-xl border p-3 text-xs cursor-pointer ${
                        selectedEmergency?.id === em.id ? 'border-[#7025C8] bg-[#F4F0FA]/60' : 'border-slate-200'
                      }`}
                    >
                      <div className="font-bold text-[#24123B]">
                        {em.referenceCode} · {em.priority} · {em.category}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        {em.addressText} · {em.status.replace(/_/g, ' ')}
                      </div>
                    </button>
                  ))}
                </div>
                <div className="lg:col-span-7">
                  <DispatchContextualPanel
                    selectedEmergency={selectedEmergency}
                    selectedAmbulance={selectedAmbulance}
                    selectedHospital={selectedHospital}
                    hospitals={hospitals}
                    firstResponders={firstResponders}
                    canAssign={canAssign}
                    canEscalate={canEscalate}
                    onRefresh={fetchDispatchData}
                    onActionFeedback={(msg) => setActionMsg(msg)}
                    onDraftDirtyChange={handleDraftDirtyChange}
                  />
                </div>
              </div>
            )}

            {activeTab === 'ambulances' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
                <h2 className="text-base font-bold text-[#24123B] mb-4">
                  Corridor Fleet Availability & Readiness ({filteredAmbulances.length})
                </h2>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2.5 pr-4">Unit</th>
                      <th className="py-2.5 pr-4">Type</th>
                      <th className="py-2.5 pr-4">Provider</th>
                      <th className="py-2.5 pr-4">GPS Telemetry</th>
                      <th className="py-2.5 pr-4">Readiness</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {filteredAmbulances.map((a) => (
                      <tr
                        key={a.id}
                        onClick={() => {
                          setSelectedAmbulance(a);
                          onNavigate('/dispatch/dashboard');
                        }}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="py-3 pr-4 font-bold text-[#7025C8]">{a.unitCode}</td>
                        <td className="py-3 pr-4 font-semibold">{a.category}</td>
                        <td className="py-3 pr-4 text-slate-600">{a.ownershipType === 'COMPANY_OWNED' ? 'Company Fleet' : a.providerName}</td>
                        <td className={`py-3 pr-4 font-mono ${a.isGpsStale ? 'text-[#E53935]' : 'text-slate-600'}`}>
                          {a.lat.toFixed(4)}, {a.lng.toFixed(4)} ({a.gpsAgeMinutes ?? 0}m)
                        </td>
                        <td className="py-3 pr-4 text-slate-600">
                          {a.readinessAlerts && a.readinessAlerts.length > 0 ? a.readinessAlerts.join(', ') : 'All Checks OK'}
                        </td>
                        <td className="py-3 font-semibold">{a.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'hospitals' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
                <h2 className="text-base font-bold text-[#24123B] mb-4">
                  Receiving Hospital Bed Capacity & Verification Status ({filteredHospitals.length})
                </h2>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2.5 pr-4">Hospital</th>
                      <th className="py-2.5 pr-4">Receiving Status</th>
                      <th className="py-2.5 pr-4">ICU Beds</th>
                      <th className="py-2.5 pr-4">General Beds</th>
                      <th className="py-2.5 pr-4">Maternity / Neonatal</th>
                      <th className="py-2.5">Capacity Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {filteredHospitals.map((h) => (
                      <tr key={h.id}>
                        <td className="py-3 pr-4 font-semibold text-[#24123B]">{h.name}</td>
                        <td className="py-3 pr-4 font-semibold text-[#168A50]">{h.receivingStatus}</td>
                        <td className="py-3 pr-4">{h.icuBedsAvailable} ({h.icuStatus.replace(/_/g, ' ')})</td>
                        <td className="py-3 pr-4">{h.generalBedsAvailable} ({h.generalStatus.replace(/_/g, ' ')})</td>
                        <td className="py-3 pr-4">{h.maternityBedsAvailable} / {h.neonatalBedsAvailable}</td>
                        <td className="py-3 text-slate-500">{new Date(h.capacityUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'escalations' && canEscalate && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#24123B]">Supervisor Escalations Queue ({escalatedIncidents.length})</h2>
                  <p className="text-xs text-slate-500">High-acuity incidents requiring immediate supervisor triage, timeout override, or diversion control.</p>
                </div>
                <div className="space-y-3">
                  {activeIncidents.map((em) => (
                    <div key={em.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-mono font-bold text-[#E53935]">{em.referenceCode} · {em.priority} · {em.status.replace(/_/g, ' ')}</p>
                        <p className="font-bold text-[#24123B] mt-0.5">{em.category} · {em.addressText}</p>
                        {em.escalatedReason && <p className="text-slate-600 mt-0.5">Escalation Note: {em.escalatedReason}</p>}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEmergency(em);
                            onNavigate('/dispatch/assignments');
                          }}
                          className="rounded-lg bg-[#7025C8] px-3 py-1.5 font-semibold text-white cursor-pointer"
                        >
                          Open Workspace
                        </button>
                        {em.priority !== 'CRITICAL' && (
                          <button
                            type="button"
                            onClick={() => handleEscalate(em.id)}
                            className="rounded-lg bg-[#E53935] px-3 py-1.5 font-semibold text-white cursor-pointer"
                          >
                            Escalate to CRITICAL
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'mci' && canEscalate && (
              <DispatchMassCasualtyPanel ambulances={ambulances} hospitals={hospitals} />
            )}

            {activeTab === 'shifts' && <DispatchShiftsPanel canManage={canAssign} />}

            {activeTab === 'history' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="text-base font-bold text-[#24123B]">Completed & Historical Incidents ({historicalIncidents.length})</h2>
                {historicalIncidents.length === 0 ? (
                  <p className="text-xs text-slate-500">No closed or completed emergency incidents yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {historicalIncidents.map((em) => (
                      <div key={em.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono font-bold text-[#7025C8]">{em.referenceCode} · {em.category}</p>
                          <p className="text-slate-600">{em.addressText} · Caller: {em.callerName}</p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 font-semibold text-slate-700">
                          {em.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'reports' && (
              <DispatchAnalyticsPanel range={filters.range} canApproveStandby={canEscalate} />
            )}

            {activeTab === 'notifications' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h2 className="text-base font-bold text-[#24123B]">Automated Operational Alerts ({liveAlerts.length})</h2>
                  {liveAlerts.length === 0 ? (
                    <p className="text-slate-500">No timeout or readiness alerts triggered right now.</p>
                  ) : (
                    liveAlerts.map((al) => (
                      <div
                        key={al.id}
                        className={`rounded-xl border p-3 ${
                          al.severity === 'CRITICAL' ? 'bg-red-50 border-red-200 text-[#E53935]' : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        <p className="font-bold">{al.title}</p>
                        <p className="mt-0.5">{al.detail}</p>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h2 className="text-base font-bold text-[#24123B]">Notification Delivery Logs ({notifLogs.length})</h2>
                  <div className="space-y-2 max-h-[420px] overflow-y-auto">
                    {notifLogs.map((log) => (
                      <div key={log.id} className="rounded-xl border border-slate-200 p-3">
                        <div className="flex justify-between font-bold text-[#24123B]">
                          <span>{log.title}</span>
                          <span className="font-mono text-[#7025C8]">{log.channel} · {log.status}</span>
                        </div>
                        <p className="text-slate-600 mt-0.5">{log.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'profile' && (
              <div className="max-w-2xl bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
                <h2 className="text-base font-bold text-[#24123B]">Command Centre Operator Profile</h2>
                <p><strong>Operator:</strong> {user?.fullName}</p>
                <p><strong>Email:</strong> {user?.email}</p>
                <p><strong>Assigned Role:</strong> <span className="font-mono font-bold text-[#7025C8]">{user?.role}</span></p>
                <div>
                  <p className="font-bold text-[#24123B] mb-1.5">Active Command Permissions</p>
                  <div className="flex flex-wrap gap-1.5">
                    {perms.map((p) => (
                      <span key={p} className="px-2.5 py-1 rounded-lg bg-[#F4F0FA] font-mono text-[#7025C8]">{p}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="max-w-2xl bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-xs">
                <h2 className="text-base font-bold text-[#24123B]">Dispatch Workstation Settings</h2>
                <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 cursor-pointer">
                  <div>
                    <p className="font-bold text-[#24123B]">Audible New SOS Queue Chime</p>
                    <p className="text-slate-500">Alert dispatcher workstation when CRITICAL emergencies arrive.</p>
                  </div>
                  <input type="checkbox" checked={soundAlerts} onChange={(e) => setSoundAlerts(e.target.checked)} className="accent-[#7025C8]" />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 cursor-pointer">
                  <div>
                    <p className="font-bold text-[#24123B]">Pin CRITICAL Incidents to Top of Queue</p>
                    <p className="text-slate-500">Keep unacknowledged life-threatening calls highlighted first.</p>
                  </div>
                  <input type="checkbox" checked={autoPrioritiseCritical} onChange={(e) => setAutoPrioritiseCritical(e.target.checked)} className="accent-[#7025C8]" />
                </label>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  );
};
