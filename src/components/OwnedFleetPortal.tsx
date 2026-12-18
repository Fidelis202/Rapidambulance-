import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  Activity,
  BarChart3,
  CalendarClock,
  FileText,
  Fuel,
  LayoutDashboard,
  Navigation as NavigationIcon,
  Plus,
  Settings,
  ShieldAlert,
  Truck,
  UserCog,
  Users,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { FleetReadinessPanel } from './ecosystem/FleetReadinessPanel.tsx';
import { DriverTrackingPanel } from './tracking/DriverTrackingPanel.tsx';
import { GpsDeviceRegistryPanel } from './tracking/GpsDeviceRegistryPanel.tsx';
import { formatNgn, type AmbulanceRecord } from '../types/rapid.ts';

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

interface MaintenanceLogItem {
  id: string;
  ambulanceId: string;
  logType: string;
  description: string;
  costNgn: string;
  performedAt: string;
}

interface OwnedFleetPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type FleetSection =
  | 'overview'
  | 'fleet-overview'
  | 'vehicles'
  | 'vehicle-details'
  | 'drivers'
  | 'crew'
  | 'schedules'
  | 'maintenance'
  | 'fuel'
  | 'compliance'
  | 'gps'
  | 'reports'
  | 'settings';

export const OwnedFleetPortal: React.FC<OwnedFleetPortalProps> = ({ pathname, onNavigate }) => {
  const { user } = useAuth();
  const { portalSearchQuery } = useNavigation();
  const perms = user?.permissions ?? [];
  const canManageFleet = perms.includes('fleet:manage_owned');
  const canLogMaintenance = perms.includes('fleet:maintenance_log');
  const canManageCrew = perms.includes('crew:manage_organisation');

  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/fleet/dashboard';
  const section: FleetSection = cleanPath.startsWith('/fleet/overview')
    ? 'fleet-overview'
    : cleanPath.startsWith('/fleet/vehicle-details')
      ? 'vehicle-details'
      : cleanPath.startsWith('/fleet/vehicles')
        ? 'vehicles'
        : cleanPath.startsWith('/fleet/drivers')
          ? 'drivers'
          : cleanPath.startsWith('/fleet/crew')
            ? 'crew'
            : cleanPath.startsWith('/fleet/schedules')
              ? 'schedules'
              : cleanPath.startsWith('/fleet/fuel')
                ? 'fuel'
                : cleanPath.startsWith('/fleet/maintenance')
                  ? 'maintenance'
                  : cleanPath.startsWith('/fleet/compliance')
                    ? 'compliance'
                    : cleanPath.startsWith('/fleet/gps')
                      ? 'gps'
                      : cleanPath.startsWith('/fleet/reports')
                        ? 'reports'
                        : cleanPath.startsWith('/fleet/settings')
                          ? 'settings'
                          : 'overview';

  const [ambulances, setAmbulances] = useState<AmbulanceRecord[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [crew, setCrew] = useState<CrewItem[]>([]);
  const [logs, setLogs] = useState<MaintenanceLogItem[]>([]);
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

  const [logForm, setLogForm] = useState({
    ambulanceId: '',
    logType: 'FUEL',
    description: '',
    costNgn: '28000',
  });

  const [showCrewForm, setShowCrewForm] = useState(false);
  const [crewForm, setCrewForm] = useState({
    fullName: '',
    roleType: 'PARAMEDIC',
    licenceNumber: '',
    qualificationSummary: 'ALS / Critical Care',
    phone: '',
    ambulanceId: '',
  });

  const loadData = useCallback(async () => {
    try {
      const res = await authFetch('/api/v1/ambulances');
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Unable to load company fleet.');
        return;
      }
      setErrorMsg(null);
      const owned: AmbulanceRecord[] = data.ambulances ?? [];
      setAmbulances(owned);
      setCrew(data.crew ?? []);
      setLogs(data.maintenanceLogs ?? []);
      if (owned[0]) {
        if (!logForm.ambulanceId) setLogForm((prev) => ({ ...prev, ambulanceId: owned[0].id }));
        if (!selectedVehicleId) setSelectedVehicleId(owned[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [logForm.ambulanceId, selectedVehicleId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRegisterOwnedUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFleet) return;
    const res = await authFetch('/api/v1/ambulances', {
      method: 'POST',
      body: JSON.stringify(ambForm),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Company unit ${data.ambulance.unitCode} commissioned into owned fleet.`);
      setShowAmbForm(false);
      setAmbForm({ unitCode: '', registrationNumber: '', makeModel: '', category: 'ALS', baseLocation: '', equipmentSummary: '' });
      loadData();
    } else {
      setNotice(data.error || 'Could not commission vehicle.');
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    const res = await authFetch(`/api/v1/ambulances/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Owned vehicle status set to ${status}.`);
      loadData();
    } else {
      setNotice(data.error || 'Could not update vehicle status.');
    }
  };

  const handleCreateLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logForm.ambulanceId || !canLogMaintenance) return;
    const res = await authFetch('/api/v1/fleet/logs', {
      method: 'POST',
      body: JSON.stringify(logForm),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice('Fuel / maintenance ledger entry recorded.');
      setLogForm({ ...logForm, description: '' });
      loadData();
    } else {
      setNotice(data.error || 'Could not save maintenance log.');
    }
  };

  const handleRegisterCrew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCrew) return;
    const res = await authFetch('/api/v1/crew', {
      method: 'POST',
      body: JSON.stringify({ ...crewForm, ambulanceId: crewForm.ambulanceId || null }),
    });
    if (res.ok) {
      setNotice('Company staff crew member added to duty roster.');
      setShowCrewForm(false);
      setCrewForm({ fullName: '', roleType: 'PARAMEDIC', licenceNumber: '', qualificationSummary: 'ALS / Critical Care', phone: '', ambulanceId: '' });
      loadData();
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredAmbulances = useMemo(
    () => (q ? ambulances.filter((a) => `${a.unitCode} ${a.makeModel} ${a.registrationNumber} ${a.baseLocation}`.toLowerCase().includes(q)) : ambulances),
    [ambulances, q],
  );
  const filteredLogs = useMemo(
    () =>
      logs.filter((l) => {
        if (section === 'fuel' && l.logType !== 'FUEL') return false;
        if (!q) return true;
        return `${l.logType} ${l.description}`.toLowerCase().includes(q);
      }),
    [logs, q, section],
  );
  const filteredCrew = useMemo(
    () =>
      crew.filter((c) => {
        if (section === 'drivers' && c.roleType !== 'DRIVER') return false;
        if (!q) return true;
        return `${c.fullName} ${c.roleType} ${c.licenceNumber}`.toLowerCase().includes(q);
      }),
    [crew, q, section],
  );

  const selectedVehicle = ambulances.find((a) => a.id === selectedVehicleId) ?? ambulances[0] ?? null;
  const availCount = ambulances.filter((a) => a.status === 'AVAILABLE').length;
  const activeCount = ambulances.filter((a) => !['AVAILABLE', 'MAINTENANCE', 'OFFLINE', 'SUSPENDED'].includes(a.status)).length;
  const maintCount = ambulances.filter((a) => ['MAINTENANCE', 'OFFLINE', 'SUSPENDED'].includes(a.status)).length;
  const totalOpEx = logs.reduce((sum, l) => sum + Number(l.costNgn || 0), 0);

  const pieData = [
    { name: 'Available', value: availCount, color: '#168A50' },
    { name: 'Deployed', value: activeCount, color: '#7025C8' },
    { name: 'Maintenance', value: maintCount, color: '#F0A51B' },
  ].filter((d) => d.value > 0);

  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/fleet/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'fleet-overview', path: '/fleet/overview', label: 'Fleet Overview', icon: Activity },
    { id: 'vehicles', path: '/fleet/vehicles', label: 'Ambulances', icon: Truck },
    { id: 'vehicle-details', path: '/fleet/vehicle-details', label: 'Vehicle Details', icon: FileText },
    ...(canManageCrew ? [{ id: 'drivers', path: '/fleet/drivers', label: 'Drivers', icon: UserCog }] : []),
    ...(canManageCrew ? [{ id: 'crew', path: '/fleet/crew', label: 'Crew Management', icon: Users }] : []),
    { id: 'schedules', path: '/fleet/schedules', label: 'Duty Schedules', icon: CalendarClock },
    ...(canLogMaintenance ? [{ id: 'maintenance', path: '/fleet/maintenance', label: 'Vehicle Maintenance', icon: Wrench }] : []),
    ...(canLogMaintenance ? [{ id: 'fuel', path: '/fleet/fuel', label: 'Fuel Records', icon: Fuel }] : []),
    { id: 'inspections', path: '/fleet/compliance', label: 'Inspections', icon: ShieldAlert },
    { id: 'gps', path: '/fleet/gps', label: 'GPS Tracking', icon: NavigationIcon },
    { id: 'reports', path: '/fleet/reports', label: 'Fleet Reports', icon: BarChart3 },
    { id: 'settings', path: '/fleet/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <DashboardShell
      portalId="fleet"
      portalLabel="Owned Fleet Portal"
      pageTitle="RapidAmbulance Owned & Leased Fleet"
      pageSubtitle="Dedicated internal vehicle assets, preventive servicing, fuel expenses, and company staff crew"
      detailLabel={section === 'vehicle-details' && selectedVehicle ? selectedVehicle.unitCode : undefined}
      navItems={navItems}
      activeNavId={section === 'compliance' ? 'inspections' : section}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="Strictly isolated from third-party partner records. Field drivers and crew see only their assigned units."
      headerAction={
        canManageFleet ? (
          <button
            type="button"
            onClick={() => {
              onNavigate('/fleet/vehicles');
              setShowAmbForm(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7025C8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#5c1da8] whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Commission Unit
          </button>
        ) : undefined
      }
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
            Loading company-owned fleet records...
          </div>
        ) : (
          <>
            {(section === 'overview' || section === 'fleet-overview') && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs text-slate-500">{canManageFleet ? 'Owned Fleet Size' : 'Assigned Vehicles'}</p>
                    <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{ambulances.length}</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs text-slate-500">Ready for Dispatch</p>
                    <p className="text-2xl font-extrabold text-[#168A50] tabular-nums mt-1">{availCount}</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs text-slate-500">Staff Roster Entries</p>
                    <p className="text-2xl font-extrabold text-[#7025C8] tabular-nums mt-1">{crew.length}</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs text-slate-500">Fleet OpEx Logged</p>
                    <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{formatNgn(totalOpEx)}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-[#24123B]">Unit Fuel & Operational Readiness</h2>
                      <button type="button" onClick={() => onNavigate('/fleet/vehicles')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">View Vehicles →</button>
                    </div>
                    <div className="space-y-3">
                      {filteredAmbulances.map((a) => (
                        <div key={a.id} className="rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-bold text-[#24123B]">{a.unitCode} · {a.makeModel} ({a.category})</p>
                            <p className="text-slate-500 mt-0.5 tabular-nums">Base: {a.baseLocation} · Odometer: {a.mileageKm.toLocaleString()} km</p>
                          </div>
                          <div className="flex items-center gap-4 tabular-nums">
                            <div><span className="text-slate-500">Fuel: </span><strong className="text-[#24123B]">{a.fuelLevelPct}%</strong></div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedVehicleId(a.id);
                                onNavigate('/fleet/vehicle-details');
                              }}
                              className="font-bold text-[#7025C8] hover:underline cursor-pointer"
                            >
                              Inspect →
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
                    <h2 className="text-base font-bold text-[#24123B]">Asset Status Split</h2>
                    <div className="h-52 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={pieData.length ? pieData : [{ name: 'None', value: 1, color: '#E2E8F0' }]} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={3}>
                            {(pieData.length ? pieData : [{ name: 'None', value: 1, color: '#E2E8F0' }]).map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="flex justify-center gap-5 text-xs tabular-nums text-slate-600">
                      <span>Available: <strong>{availCount}</strong></span>
                      <span>Deployed: <strong>{activeCount}</strong></span>
                      <span>Maint: <strong>{maintCount}</strong></span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {section === 'vehicles' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#24123B]">Company-Owned Vehicles ({filteredAmbulances.length})</h2>
                  {canManageFleet && (
                    <button type="button" onClick={() => setShowAmbForm(!showAmbForm)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
                      <Plus className="w-3.5 h-3.5" /> Commission Owned Unit
                    </button>
                  )}
                </div>

                {showAmbForm && canManageFleet && (
                  <form onSubmit={handleRegisterOwnedUnit} className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <input required placeholder="Unit Code (e.g. RA-109)" value={ambForm.unitCode} onChange={(e) => setAmbForm({ ...ambForm, unitCode: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input required placeholder="Plate Reg (e.g. LND-884RA)" value={ambForm.registrationNumber} onChange={(e) => setAmbForm({ ...ambForm, registrationNumber: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input required placeholder="Make & Model" value={ambForm.makeModel} onChange={(e) => setAmbForm({ ...ambForm, makeModel: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <select value={ambForm.category} onChange={(e) => setAmbForm({ ...ambForm, category: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <option value="BLS">BLS</option>
                      <option value="ALS">ALS</option>
                      <option value="NEONATAL">Neonatal</option>
                      <option value="MATERNITY">Maternity</option>
                    </select>
                    <input required placeholder="Base Station" value={ambForm.baseLocation} onChange={(e) => setAmbForm({ ...ambForm, baseLocation: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input placeholder="Equipment Summary" value={ambForm.equipmentSummary} onChange={(e) => setAmbForm({ ...ambForm, equipmentSummary: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <button type="button" onClick={() => setShowAmbForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white cursor-pointer">Cancel</button>
                      <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#7025C8] text-white font-semibold cursor-pointer">Commission Unit</button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 pr-4">Unit</th>
                        <th className="py-2.5 pr-4">Vehicle & Plate</th>
                        <th className="py-2.5 pr-4">Base</th>
                        <th className="py-2.5 pr-4">Fuel / Mileage</th>
                        <th className="py-2.5 pr-4">Status</th>
                        <th className="py-2.5">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {filteredAmbulances.map((a) => (
                        <tr key={a.id}>
                          <td className="py-3 pr-4 font-bold text-[#7025C8]">{a.unitCode} ({a.category})</td>
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-[#24123B]">{a.makeModel}</p>
                            <p className="text-[11px] text-slate-500">{a.registrationNumber}</p>
                          </td>
                          <td className="py-3 pr-4 text-slate-600">{a.baseLocation}</td>
                          <td className="py-3 pr-4 text-slate-600">{a.fuelLevelPct}% · {a.mileageKm.toLocaleString()} km</td>
                          <td className="py-3 pr-4">
                            <select value={a.status} onChange={(e) => handleStatusChange(a.id, e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold bg-white">
                              <option value="AVAILABLE">AVAILABLE</option>
                              <option value="MAINTENANCE">MAINTENANCE</option>
                              <option value="OFFLINE">OFFLINE</option>
                              <option value="EN_ROUTE">EN_ROUTE</option>
                            </select>
                          </td>
                          <td className="py-3">
                            <button type="button" onClick={() => { setSelectedVehicleId(a.id); onNavigate('/fleet/vehicle-details'); }} className="text-[#7025C8] font-semibold hover:underline cursor-pointer">
                              View Spec
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {section === 'vehicle-details' && selectedVehicle && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-base font-bold text-[#24123B]">{selectedVehicle.unitCode} · {selectedVehicle.makeModel}</h2>
                    <p className="text-slate-500">{selectedVehicle.registrationNumber} · Base: {selectedVehicle.baseLocation}</p>
                  </div>
                  <select
                    value={selectedVehicle.id}
                    onChange={(e) => setSelectedVehicleId(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 font-semibold bg-white"
                  >
                    {ambulances.map((a) => <option key={a.id} value={a.id}>{a.unitCode} ({a.category})</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
                  <div className="rounded-xl bg-[#F4F0FA] p-4"><p className="text-slate-500">Status</p><p className="font-bold text-[#7025C8] mt-1">{selectedVehicle.status}</p></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Fuel Level</p><p className="font-bold text-[#24123B] mt-1">{selectedVehicle.fuelLevelPct}%</p></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Odometer</p><p className="font-bold text-[#24123B] mt-1">{selectedVehicle.mileageKm.toLocaleString()} km</p></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Insurance Valid</p><p className="font-bold text-[#168A50] mt-1">{selectedVehicle.insuranceUntil}</p></div>
                </div>
                <p className="text-slate-600"><strong>Clinical Equipment:</strong> {selectedVehicle.equipmentSummary}</p>
              </div>
            )}

            {section === 'schedules' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="text-base font-bold text-[#24123B]">Crew & Driver Shift Readiness</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredCrew.map((c) => (
                    <div key={c.id} className="rounded-xl border border-slate-200 p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between font-bold text-sm text-[#24123B]">
                        <span>{c.fullName}</span>
                        <span className="text-[#168A50]">{c.dutyStatus}</span>
                      </div>
                      <p className="text-slate-600">{c.roleType} · {c.licenceNumber}</p>
                      <p className="text-slate-500">{c.qualificationSummary} · {c.phone}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(section === 'maintenance' || section === 'fuel') && canLogMaintenance && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
                <h2 className="text-base font-bold text-[#24123B] flex items-center gap-2">
                  <Fuel className="w-4 h-4 text-[#7025C8]" />
                  {section === 'fuel' ? 'Owned Fleet Fuel Refill Ledger' : 'Fuel Refills, Mechanical Repairs & Inspection Logs'}
                </h2>
                <form onSubmit={handleCreateLog} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <select required value={logForm.ambulanceId} onChange={(e) => setLogForm({ ...logForm, ambulanceId: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
                    <option value="">Select Company Unit...</option>
                    {ambulances.map((a) => <option key={a.id} value={a.id}>{a.unitCode} ({a.makeModel})</option>)}
                  </select>
                  <select value={section === 'fuel' ? 'FUEL' : logForm.logType} onChange={(e) => setLogForm({ ...logForm, logType: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
                    <option value="FUEL">Fuel Refill</option>
                    <option value="INSPECTION">Safety Inspection</option>
                    <option value="MAINTENANCE">Routine Service</option>
                    <option value="REPAIR">Mechanical Repair</option>
                  </select>
                  <input required placeholder="Service / Fuel details" value={logForm.description} onChange={(e) => setLogForm({ ...logForm, description: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2.5" />
                  <div className="flex gap-2">
                    <input type="number" placeholder="₦ Cost" value={logForm.costNgn} onChange={(e) => setLogForm({ ...logForm, costNgn: e.target.value })} className="w-28 rounded-xl border border-slate-300 px-3 py-2.5 tabular-nums" />
                    <button type="submit" className="flex-1 rounded-xl bg-[#7025C8] text-white font-semibold px-3 py-2.5 cursor-pointer">Record</button>
                  </div>
                </form>

                <div className="divide-y divide-slate-100 text-xs">
                  {filteredLogs.map((l) => (
                    <div key={l.id} className="py-3 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-[#7025C8] mr-2">{l.logType}</span>
                        <span className="text-slate-700">{l.description}</span>
                      </div>
                      <span className="font-bold text-[#24123B] tabular-nums">{formatNgn(l.costNgn)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(section === 'compliance' || section === 'gps') && (
              <div className="space-y-5">
                {section === 'compliance' && <FleetReadinessPanel />}
                {section === 'gps' && (
                  <>
                    <DriverTrackingPanel ambulances={filteredAmbulances} onLocationSent={loadData} />
                    <GpsDeviceRegistryPanel
                      ambulances={filteredAmbulances}
                      canManageDevices={canManageFleet}
                      canResolveDiscrepancies={canManageFleet}
                    />
                  </>
                )}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <h2 className="text-base font-bold text-[#24123B]">
                    {section === 'gps' ? 'Company Fleet Live GPS Telemetry' : 'Roadworthiness & Insurance Renewal Schedule'}
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2.5 pr-4">Unit</th>
                          <th className="py-2.5 pr-4">Plate Number</th>
                          <th className="py-2.5 pr-4">Coordinates / Base</th>
                          <th className="py-2.5 pr-4">Confidence</th>
                          <th className="py-2.5">GPS Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {filteredAmbulances.map((a) => (
                          <tr key={a.id}>
                            <td className="py-3 pr-4 font-bold text-[#7025C8]">{a.unitCode}</td>
                            <td className="py-3 pr-4 font-semibold text-[#24123B]">{a.registrationNumber}</td>
                            <td className="py-3 pr-4 font-mono text-slate-700">{a.lat.toFixed(4)}, {a.lng.toFixed(4)} ({a.baseLocation})</td>
                            <td className="py-3 pr-4 text-slate-700 font-semibold">{a.locationConfidence || 'UNKNOWN'}</td>
                            <td className="py-3 text-slate-500">{a.gpsSource}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {(section === 'crew' || section === 'drivers') && canManageCrew && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#24123B]">
                    {section === 'drivers' ? `Company Fleet Drivers (${filteredCrew.length})` : `Company-Employed Medical & Driver Staff (${filteredCrew.length})`}
                  </h2>
                  <button type="button" onClick={() => setShowCrewForm(!showCrewForm)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
                    <Plus className="w-3.5 h-3.5" /> Add Staff Member
                  </button>
                </div>

                {showCrewForm && (
                  <form onSubmit={handleRegisterCrew} className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <input required placeholder="Full Name" value={crewForm.fullName} onChange={(e) => setCrewForm({ ...crewForm, fullName: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <select value={crewForm.roleType} onChange={(e) => setCrewForm({ ...crewForm, roleType: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <option value="PARAMEDIC">Paramedic</option>
                      <option value="NURSE">ICU Nurse</option>
                      <option value="DOCTOR">Flight / Trauma Doctor</option>
                      <option value="DRIVER">Fleet Driver</option>
                    </select>
                    <input required placeholder="Licence Ref" value={crewForm.licenceNumber} onChange={(e) => setCrewForm({ ...crewForm, licenceNumber: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <input required placeholder="Phone (+234...)" value={crewForm.phone} onChange={(e) => setCrewForm({ ...crewForm, phone: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <select value={crewForm.ambulanceId} onChange={(e) => setCrewForm({ ...crewForm, ambulanceId: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <option value="">Float / Standby</option>
                      {ambulances.map((a) => <option key={a.id} value={a.id}>{a.unitCode}</option>)}
                    </select>
                    <input placeholder="Qualification" value={crewForm.qualificationSummary} onChange={(e) => setCrewForm({ ...crewForm, qualificationSummary: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <button type="button" onClick={() => setShowCrewForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white cursor-pointer">Cancel</button>
                      <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#7025C8] text-white font-semibold cursor-pointer">Save Staff</button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredCrew.map((c) => (
                    <div key={c.id} className="rounded-xl border border-slate-200 p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between font-bold text-sm text-[#24123B]">
                        <span>{c.fullName}</span>
                        <span className="text-[#168A50]">{c.verificationStatus}</span>
                      </div>
                      <p className="text-slate-600">{c.roleType} · {c.licenceNumber}</p>
                      <p className="text-slate-500">{c.qualificationSummary}</p>
                      <p className="font-semibold text-slate-700 pt-1 tabular-nums">Duty: {c.dutyStatus} · {c.phone}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(section === 'reports' || section === 'settings') && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-xs">
                <h2 className="text-base font-bold text-[#24123B]">
                  {section === 'reports' ? 'Owned Fleet Utilisation & OpEx Report' : 'Owned Fleet Operational Settings'}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-xl bg-[#F4F0FA] p-4"><p className="text-slate-500">Total Units</p><p className="text-2xl font-extrabold text-[#7025C8] tabular-nums mt-1">{ambulances.length}</p></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Logged OpEx</p><p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{formatNgn(totalOpEx)}</p></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-slate-500">Staff Roster</p><p className="text-2xl font-extrabold text-[#168A50] tabular-nums mt-1">{crew.length}</p></div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  );
};
