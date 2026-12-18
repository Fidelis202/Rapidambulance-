import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ambulance,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  HeartPulse,
  LayoutDashboard,
  Settings,
  Sliders,
  Stethoscope,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { PatientHandoverPanel } from './ecosystem/PatientHandoverPanel.tsx';
import type { HospitalRecord } from '../types/rapid.ts';

interface ReferralItem {
  id: string;
  emergencyId: string;
  hospitalId: string;
  ambulanceId: string;
  status: string;
  rejectionReason: string;
  clinicalNotes: string;
  expectedArrivalAt: string | null;
  handoverSummary: string;
  createdAt: string;
}

interface HospitalPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type HospitalSection =
  | 'overview'
  | 'profile'
  | 'referrals'
  | 'active-referrals'
  | 'receiving'
  | 'capacity'
  | 'services'
  | 'handover'
  | 'reports'
  | 'notifications'
  | 'staff'
  | 'settings';

export const HospitalPortal: React.FC<HospitalPortalProps> = ({ pathname, onNavigate }) => {
  const { user } = useAuth();
  const { portalSearchQuery, setNavigationGuard } = useNavigation();
  const perms = user?.permissions ?? [];
  const canManageOwn = perms.includes('hospital:manage_own');
  const canManageReferrals = perms.includes('referral:manage_own');

  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/hospital/dashboard';
  const section: HospitalSection = cleanPath.startsWith('/hospital/profile')
    ? 'profile'
    : cleanPath.startsWith('/hospital/referrals')
      ? 'referrals'
      : cleanPath.startsWith('/hospital/arrivals')
        ? 'active-referrals'
        : cleanPath.startsWith('/hospital/receiving')
          ? 'receiving'
          : cleanPath.startsWith('/hospital/capacity')
            ? 'capacity'
            : cleanPath.startsWith('/hospital/services')
              ? 'services'
              : cleanPath.startsWith('/hospital/handover')
                ? 'handover'
                : cleanPath.startsWith('/hospital/reports')
                  ? 'reports'
                  : cleanPath.startsWith('/hospital/notifications')
                    ? 'notifications'
                    : cleanPath.startsWith('/hospital/staff')
                      ? 'staff'
                      : cleanPath.startsWith('/hospital/settings')
                        ? 'settings'
                        : 'overview';

  const [hospital, setHospital] = useState<HospitalRecord | null>(null);
  const [referrals, setReferrals] = useState<ReferralItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [capForm, setCapForm] = useState({
    receivingStatus: 'RECEIVING',
    icuBedsAvailable: 4,
    icuStatus: 'CONFIRMED_AVAILABLE',
    generalBedsAvailable: 18,
    generalStatus: 'CONFIRMED_AVAILABLE',
    maternityBedsAvailable: 6,
    maternityStatus: 'CONFIRMED_AVAILABLE',
    neonatalBedsAvailable: 2,
    neonatalStatus: 'CONFIRMED_AVAILABLE',
    theatreAvailable: true,
  });

  const loadHospitalDashboard = useCallback(async () => {
    try {
      const res = await authFetch('/api/v1/hospital/dashboard');
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not load bound hospital workspace.');
        return;
      }
      setErrorMsg(null);
      const hosp: HospitalRecord | null = data.hospital ?? data.hospitals?.[0] ?? null;
      setHospital(hosp);
      setReferrals(data.referrals ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHospitalDashboard();
  }, [loadHospitalDashboard]);

  useEffect(() => {
    if (hospital) {
      setCapForm({
        receivingStatus: hospital.receivingStatus,
        icuBedsAvailable: hospital.icuBedsAvailable,
        icuStatus: hospital.icuStatus,
        generalBedsAvailable: hospital.generalBedsAvailable,
        generalStatus: hospital.generalStatus,
        maternityBedsAvailable: hospital.maternityBedsAvailable,
        maternityStatus: hospital.maternityStatus,
        neonatalBedsAvailable: hospital.neonatalBedsAvailable,
        neonatalStatus: hospital.neonatalStatus,
        theatreAvailable: hospital.theatreAvailable,
      });
    }
  }, [hospital?.id]);

  // Guard unsaved bed capacity changes on /hospital/capacity
  useEffect(() => {
    if (
      section === 'capacity' &&
      hospital &&
      (capForm.receivingStatus !== hospital.receivingStatus ||
        capForm.icuBedsAvailable !== hospital.icuBedsAvailable ||
        capForm.generalBedsAvailable !== hospital.generalBedsAvailable)
    ) {
      setNavigationGuard('You have unpublished hospital bed capacity changes. Publish before leaving so Dispatch routes accurately.');
    } else {
      setNavigationGuard(null);
    }
    return () => setNavigationGuard(null);
  }, [capForm.generalBedsAvailable, capForm.icuBedsAvailable, capForm.receivingStatus, hospital, section, setNavigationGuard]);

  const handleSaveCapacity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hospital || !canManageOwn) return;
    const res = await authFetch(`/api/v1/hospitals/${hospital.id}/capacity`, {
      method: 'PATCH',
      body: JSON.stringify(capForm),
    });
    const data = await res.json();
    if (res.ok) {
      setNavigationGuard(null);
      setNotice(`Live capacity published for ${hospital.name} at ${new Date().toLocaleTimeString()}.`);
      loadHospitalDashboard();
    } else {
      setNotice(data.error || 'Capacity update failed.');
    }
  };

  const handleReferralAction = async (
    refId: string,
    status: 'ACCEPTED' | 'REJECTED' | 'ARRIVED' | 'HANDOVER_COMPLETED',
  ) => {
    if (!canManageReferrals) return;
    const res = await authFetch(`/api/v1/referrals/${refId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        rejectionReason: status === 'REJECTED' ? 'ICU at full occupancy — diverting to alternate receiving facility' : '',
        handoverSummary: status === 'HANDOVER_COMPLETED' ? 'Patient received by ER Trauma Team; vitals documented.' : '',
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Referral updated to ${status.replace(/_/g, ' ')}.`);
      loadHospitalDashboard();
    } else {
      setNotice(data.error || 'Referral update failed.');
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredReferrals = useMemo(
    () => (q ? referrals.filter((r) => `${r.id} ${r.status} ${r.clinicalNotes}`.toLowerCase().includes(q)) : referrals),
    [referrals, q],
  );
  const pendingReferrals = referrals.filter((r) => r.status === 'PENDING');
  const arrivalReferrals = filteredReferrals.filter((r) => ['ACCEPTED', 'ARRIVED', 'HANDOVER_COMPLETED'].includes(r.status));

  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/hospital/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'profile', path: '/hospital/profile', label: 'Hospital Profile', icon: Building2 },
    { id: 'referrals', path: '/hospital/referrals', label: 'Incoming Referrals', icon: ClipboardCheck, badge: pendingReferrals.length || undefined },
    { id: 'active-referrals', path: '/hospital/arrivals', label: 'Active Referrals', icon: Ambulance },
    { id: 'receiving', path: '/hospital/receiving', label: 'Emergency Receiving', icon: HeartPulse },
    ...(canManageOwn ? [{ id: 'capacity', path: '/hospital/capacity', label: 'Bed Capacity', icon: Sliders }] : []),
    { id: 'services', path: '/hospital/services', label: 'Hospital Services', icon: Stethoscope },
    { id: 'handover', path: '/hospital/handover', label: 'Patient Handover', icon: Activity },
    { id: 'reports', path: '/hospital/reports', label: 'Hospital Reports', icon: BarChart3 },
    { id: 'notifications', path: '/hospital/notifications', label: 'Notifications', icon: Bell, badge: pendingReferrals.length || undefined },
    ...(canManageOwn ? [{ id: 'staff', path: '/hospital/staff', label: 'Staff Management', icon: Users }] : []),
    { id: 'settings', path: '/hospital/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <DashboardShell
      portalId="hospital"
      portalLabel="Hospital Portal"
      pageTitle={hospital ? hospital.name : 'Healthcare Facility Portal'}
      pageSubtitle={hospital ? `${hospital.territory} · Status: ${hospital.receivingStatus}` : 'Bed readiness & ambulance ER handovers'}
      navItems={navItems}
      activeNavId={section}
      notificationCount={pendingReferrals.length}
      badges={{ referrals: pendingReferrals.length || undefined, notifications: pendingReferrals.length || undefined }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="Strictly scoped to your single verified healthcare facility. Cross-hospital records are blocked."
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
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">Loading hospital portal...</div>
        ) : hospital && (
          <>
            {(section === 'overview' || section === 'receiving') && (
              <div className="space-y-6">
                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-[#7025C8]">{hospital.territory} Emergency Network</p>
                      <h2 className="text-lg font-bold text-[#24123B] mt-0.5">{hospital.name}</h2>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        Last capacity update: {new Date(hospital.capacityUpdatedAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-xs font-bold px-3 py-1.5 rounded-lg ${hospital.receivingStatus === 'RECEIVING' ? 'bg-[#168A50] text-white' : hospital.receivingStatus === 'LIMITED' ? 'bg-[#F0A51B] text-white' : 'bg-[#E53935] text-white'}`}>
                        {hospital.receivingStatus}
                      </span>
                      {canManageOwn && (
                        <button type="button" onClick={() => onNavigate('/hospital/capacity')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#24123B] hover:border-[#7025C8] cursor-pointer">
                          Edit Capacity
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-2xl bg-[#ECFDF5] border border-[#168A50]/20 p-4">
                      <p className="text-xs font-bold text-[#168A50]">ICU</p>
                      <p className="text-2xl font-extrabold text-[#14532D] tabular-nums mt-1">{hospital.icuBedsAvailable} Available</p>
                      <p className="text-[11px] text-[#168A50] mt-1">{hospital.icuStatus.replace(/_/g, ' ')}</p>
                    </div>
                    <div className="rounded-2xl bg-[#EFF6FF] border border-blue-200 p-4">
                      <p className="text-xs font-bold text-blue-700">General ER</p>
                      <p className="text-2xl font-extrabold text-blue-950 tabular-nums mt-1">{hospital.generalBedsAvailable} Available</p>
                      <p className="text-[11px] text-blue-700 mt-1">{hospital.generalStatus.replace(/_/g, ' ')}</p>
                    </div>
                    <div className="rounded-2xl bg-[#F4F0FA] border border-[#7025C8]/20 p-4">
                      <p className="text-xs font-bold text-[#7025C8]">Maternity</p>
                      <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{hospital.maternityBedsAvailable} Available</p>
                      <p className="text-[11px] text-[#7025C8] mt-1">{hospital.maternityStatus.replace(/_/g, ' ')}</p>
                    </div>
                    <div className="rounded-2xl bg-[#FFFBEB] border border-[#F0A51B]/30 p-4">
                      <p className="text-xs font-bold text-[#B45309]">Neonatal</p>
                      <p className="text-2xl font-extrabold text-[#78350F] tabular-nums mt-1">{hospital.neonatalBedsAvailable} Available</p>
                      <p className="text-[11px] text-[#B45309] mt-1">{hospital.neonatalStatus.replace(/_/g, ' ')}</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-[#24123B]">Incoming Ambulance Referrals ({referrals.length})</h3>
                    <button type="button" onClick={() => onNavigate('/hospital/referrals')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">Manage Referrals →</button>
                  </div>
                  {referrals.length === 0 ? (
                    <p className="text-xs text-slate-500">No active ambulance referrals routed to this hospital.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {referrals.slice(0, 4).map((ref) => (
                        <div key={ref.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-bold text-[#24123B]">Referral #{ref.id.slice(0, 8).toUpperCase()} · {ref.status.replace(/_/g, ' ')}</p>
                            <p className="text-slate-600 mt-0.5">{ref.clinicalNotes}</p>
                          </div>
                          {ref.status === 'PENDING' && canManageReferrals && (
                            <div className="flex gap-2">
                              <button type="button" onClick={() => handleReferralAction(ref.id, 'ACCEPTED')} className="rounded-lg bg-[#168A50] px-3 py-1.5 font-semibold text-white cursor-pointer">Accept</button>
                              <button type="button" onClick={() => handleReferralAction(ref.id, 'REJECTED')} className="rounded-lg bg-red-50 text-[#E53935] px-3 py-1.5 font-semibold cursor-pointer">Divert</button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {(section === 'referrals' || section === 'notifications') && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <h2 className="text-base font-bold text-[#24123B]">
                  {section === 'notifications' ? `ER Referral Alerts (${filteredReferrals.length})` : `Incoming Ambulance Referrals (${filteredReferrals.length})`}
                </h2>
                {filteredReferrals.length === 0 ? (
                  <p className="text-xs text-slate-500">No referrals queued for {hospital.name}.</p>
                ) : (
                  <div className="space-y-3">
                    {filteredReferrals.map((ref) => (
                      <div key={ref.id} className="rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between font-bold text-[#24123B]">
                          <span>Referral #{ref.id.slice(0, 8).toUpperCase()}</span>
                          <span className="text-[#7025C8]">{ref.status.replace(/_/g, ' ')}</span>
                        </div>
                        <p className="text-slate-600">{ref.clinicalNotes}</p>
                        {ref.rejectionReason && <p className="text-[#E53935]">Divert Reason: {ref.rejectionReason}</p>}
                        {ref.status === 'PENDING' && canManageReferrals && (
                          <div className="flex gap-2 pt-1">
                            <button type="button" onClick={() => handleReferralAction(ref.id, 'ACCEPTED')} className="inline-flex items-center gap-1 rounded-lg bg-[#168A50] px-3 py-1.5 font-semibold text-white cursor-pointer">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Accept Referral
                            </button>
                            <button type="button" onClick={() => handleReferralAction(ref.id, 'REJECTED')} className="inline-flex items-center gap-1 rounded-lg bg-red-50 text-[#E53935] px-3 py-1.5 font-semibold cursor-pointer">
                              <XCircle className="w-3.5 h-3.5" /> Divert / Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(section === 'active-referrals' || section === 'handover') && (
              <div className="space-y-5">
                <PatientHandoverPanel mode="hospital" hospitalId={hospital.id} />
                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                  <h2 className="text-base font-bold text-[#24123B]">
                    {section === 'handover' ? 'Clinical ER Patient Handover Log' : 'Ambulance Arrivals & ER Handover Log'}
                  </h2>
                  {arrivalReferrals.length === 0 ? (
                    <p className="text-xs text-slate-500">No accepted ambulances currently inbound to {hospital.name}.</p>
                  ) : (
                    <div className="space-y-3">
                      {arrivalReferrals.map((ref) => (
                        <div key={ref.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-bold text-[#24123B]">Referral #{ref.id.slice(0, 8).toUpperCase()} · {ref.status.replace(/_/g, ' ')}</p>
                            <p className="text-slate-600 mt-0.5">{ref.clinicalNotes}</p>
                            {ref.handoverSummary && <p className="text-[#168A50] font-medium mt-1">{ref.handoverSummary}</p>}
                          </div>
                          {canManageReferrals && (
                            <div className="flex gap-2">
                              {ref.status === 'ACCEPTED' && (
                                <button type="button" onClick={() => handleReferralAction(ref.id, 'ARRIVED')} className="rounded-lg bg-[#7025C8] px-3.5 py-2 font-semibold text-white cursor-pointer">
                                  Confirm Ambulance Arrival
                                </button>
                              )}
                              {ref.status === 'ARRIVED' && (
                                <button type="button" onClick={() => handleReferralAction(ref.id, 'HANDOVER_COMPLETED')} className="rounded-lg bg-[#24123B] px-3.5 py-2 font-semibold text-white cursor-pointer">
                                  Complete ER Handover
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {section === 'capacity' && canManageOwn && (
              <form onSubmit={handleSaveCapacity} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 max-w-3xl">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-[#24123B] flex items-center gap-2">
                      <Activity className="w-4 h-4 text-[#7025C8]" />
                      Update Live Bed & Service Capacity
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">Changes broadcast immediately to the Dispatch Command Centre.</p>
                  </div>
                  <select value={capForm.receivingStatus} onChange={(e) => setCapForm({ ...capForm, receivingStatus: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold bg-white">
                    <option value="RECEIVING">Receiving Patients</option>
                    <option value="LIMITED">Limited Capacity</option>
                    <option value="DIVERTING">Diverting Emergencies</option>
                    <option value="UNKNOWN">Status Unknown</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  {[
                    { label: 'ICU Beds', numKey: 'icuBedsAvailable', statusKey: 'icuStatus' },
                    { label: 'General ER Beds', numKey: 'generalBedsAvailable', statusKey: 'generalStatus' },
                    { label: 'Maternity Beds', numKey: 'maternityBedsAvailable', statusKey: 'maternityStatus' },
                    { label: 'Neonatal Beds', numKey: 'neonatalBedsAvailable', statusKey: 'neonatalStatus' },
                  ].map((ward) => (
                    <div key={ward.label} className="rounded-xl bg-[#F4F0FA]/70 border border-[#7025C8]/15 p-4 space-y-2">
                      <label className="block font-bold text-[#24123B]">{ward.label}</label>
                      <div className="flex items-center gap-2">
                        <input type="number" min={0} value={capForm[ward.numKey as keyof typeof capForm] as number} onChange={(e) => setCapForm({ ...capForm, [ward.numKey]: Number(e.target.value) })} className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold tabular-nums" />
                        <select value={capForm[ward.statusKey as keyof typeof capForm] as string} onChange={(e) => setCapForm({ ...capForm, [ward.statusKey]: e.target.value })} className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs">
                          <option value="CONFIRMED_AVAILABLE">Confirmed Available</option>
                          <option value="REPORTED_AVAILABLE">Reported Available</option>
                          <option value="UNKNOWN">Unknown</option>
                          <option value="UNAVAILABLE">Unavailable</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#24123B] cursor-pointer">
                    <input type="checkbox" checked={capForm.theatreAvailable} onChange={(e) => setCapForm({ ...capForm, theatreAvailable: e.target.checked })} className="accent-[#7025C8]" />
                    Emergency Operating Theatre Available
                  </label>
                  <button type="submit" className="rounded-xl bg-[#7025C8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#5c1da8] cursor-pointer">
                    Publish Capacity Update
                  </button>
                </div>
              </form>
            )}

            {(section === 'profile' || section === 'services' || section === 'reports' || section === 'staff' || section === 'settings') && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-xs">
                <h2 className="text-base font-bold text-[#24123B]">{hospital.name} — Facility Details & Operations</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 p-4 space-y-1"><p className="text-slate-500">Address</p><p className="font-semibold text-[#24123B]">{hospital.address}</p></div>
                  <div className="rounded-xl border border-slate-200 p-4 space-y-1"><p className="text-slate-500">ER Desk / Verification</p><p className="font-semibold text-[#24123B]">{hospital.emergencyContact} · {hospital.verificationStatus}</p></div>
                  <div className="rounded-xl border border-slate-200 p-4 space-y-1"><p className="text-slate-500">Active Referrals</p><p className="font-bold text-[#7025C8] tabular-nums">{referrals.length} logged · {arrivalReferrals.length} accepted/handover</p></div>
                  <div className="rounded-xl border border-slate-200 p-4 space-y-1"><p className="text-slate-500">Active Operator Account</p><p className="font-semibold text-[#24123B]">{user?.fullName} ({user?.role})</p></div>
                </div>
                <div>
                  <p className="font-bold text-[#24123B] mb-2">Available Clinical Services</p>
                  <div className="flex flex-wrap gap-2">
                    {(hospital.servicesJson ?? []).map((srv) => (
                      <span key={srv} className="rounded-lg bg-[#F4F0FA] px-3 py-1.5 font-semibold text-[#7025C8]">{srv}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  );
};
