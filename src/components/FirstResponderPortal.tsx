import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  ClipboardCheck,
  FileCheck2,
  History,
  LayoutDashboard,
  MapPin,
  Settings,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { RapidIDScanner } from './ecosystem/RapidIDScanner.tsx';

interface ResponderItem {
  id: string;
  fullName: string;
  phone: string;
  territory: string;
  qualification: string;
  licenceRef: string;
  verificationStatus: string;
  availabilityStatus: string;
  completedResponses: number;
}

interface ResponderAssignmentItem {
  id: string;
  emergencyId: string;
  responderId: string;
  status: string;
  notes: string;
  createdAt: string;
}

interface FirstResponderPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type ResponderSection =
  | 'desk'
  | 'assignments'
  | 'available-requests'
  | 'availability'
  | 'qualifications'
  | 'training'
  | 'history'
  | 'notifications'
  | 'profile'
  | 'settings';

export const FirstResponderPortal: React.FC<FirstResponderPortalProps> = ({
  pathname,
  onNavigate,
}) => {
  const { user } = useAuth();
  const { portalSearchQuery } = useNavigation();
  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/responder/dashboard';
  const section: ResponderSection = cleanPath.startsWith('/responder/assignments')
    ? 'assignments'
    : cleanPath.startsWith('/responder/requests')
      ? 'available-requests'
      : cleanPath.startsWith('/responder/availability')
        ? 'availability'
        : cleanPath.startsWith('/responder/qualifications')
          ? 'qualifications'
          : cleanPath.startsWith('/responder/training')
            ? 'training'
            : cleanPath.startsWith('/responder/history')
              ? 'history'
              : cleanPath.startsWith('/responder/notifications')
                ? 'notifications'
                : cleanPath.startsWith('/responder/profile')
                  ? 'profile'
                  : cleanPath.startsWith('/responder/settings')
                    ? 'settings'
                    : 'desk';

  const [responders, setResponders] = useState<ResponderItem[]>([]);
  const [assignments, setAssignments] = useState<ResponderAssignmentItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadResponders = useCallback(async () => {
    const res = await authFetch('/api/v1/responders');
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Could not load responder dashboard.');
      return;
    }
    setErrorMsg(null);
    setResponders(data.responders ?? []);
    setAssignments(data.assignments ?? []);
  }, []);

  useEffect(() => {
    loadResponders();
  }, [loadResponders]);

  const toggleDuty = async (id: string, current: string) => {
    const next = current === 'AVAILABLE' ? 'OFF_DUTY' : 'AVAILABLE';
    const res = await authFetch(`/api/v1/responders/${id}/availability`, {
      method: 'PATCH',
      body: JSON.stringify({ availabilityStatus: next }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Responder availability switched to ${next}.`);
      loadResponders();
    } else {
      setNotice(data.error || 'Could not switch duty status.');
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredAssignments = useMemo(
    () => (q ? assignments.filter((a) => `${a.id} ${a.status} ${a.notes}`.toLowerCase().includes(q)) : assignments),
    [assignments, q],
  );
  const myResponder = responders[0] ?? null;

  const navItems: SidebarNavItem[] = [
    { id: 'desk', path: '/responder/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'assignments', path: '/responder/assignments', label: 'My Assignments', icon: ClipboardCheck, badge: assignments.length || undefined },
    { id: 'available-requests', path: '/responder/requests', label: 'Available Requests', icon: AlertCircle },
    { id: 'availability', path: '/responder/availability', label: 'Availability Status', icon: MapPin },
    { id: 'qualifications', path: '/responder/qualifications', label: 'Qualification Records', icon: ShieldCheck },
    { id: 'training', path: '/responder/training', label: 'Training Records', icon: FileCheck2 },
    { id: 'history', path: '/responder/history', label: 'Response History', icon: History },
    { id: 'notifications', path: '/responder/notifications', label: 'Notifications', icon: Bell, badge: assignments.length || undefined },
    { id: 'profile', path: '/responder/profile', label: 'Profile', icon: UserCheck },
    { id: 'settings', path: '/responder/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <DashboardShell
      portalId="responder"
      portalLabel="First Responders"
      pageTitle={myResponder ? myResponder.fullName : user?.fullName || 'Verified First Responder'}
      pageSubtitle="Rapid pre-ambulance clinical stabilization within credentialed MDCN/NMCN scope"
      navItems={navItems}
      activeNavId={section}
      notificationCount={assignments.length}
      badges={{ assignments: assignments.length || undefined, notifications: assignments.length || undefined }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="First responder alerts supplement care and never delay primary ambulance dispatch."
    >
      <div className="space-y-6">
        {errorMsg && <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-[#E53935]">{errorMsg}</div>}
        {notice && (
          <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/25 px-4 py-3 text-xs font-semibold text-[#168A50] flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">Dismiss</button>
          </div>
        )}

        <div className="rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 p-4 text-xs text-[#24123B] flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#7025C8] shrink-0" />
          <span>
            <strong>Clinical Safety Doctrine:</strong> Credentialed first responders provide scene stabilization within approved scope while an ambulance is en route.
          </span>
        </div>

        {section === 'desk' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Current Duty Status</p>
                <p className={`text-2xl font-extrabold mt-1 ${myResponder?.availabilityStatus === 'AVAILABLE' ? 'text-[#168A50]' : 'text-slate-700'}`}>
                  {myResponder?.availabilityStatus ?? 'OFF_DUTY'}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Assigned Alerts</p>
                <p className="text-2xl font-extrabold text-[#7025C8] tabular-nums mt-1">{assignments.length}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Completed Stabilizations</p>
                <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{myResponder?.completedResponses ?? 0}</p>
              </div>
            </div>

            {myResponder && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <p className="font-bold text-sm text-[#24123B]">{myResponder.fullName} · {myResponder.qualification}</p>
                  <p className="text-slate-500 mt-0.5">{myResponder.territory} · Licence: {myResponder.licenceRef} · {myResponder.verificationStatus}</p>
                </div>
                <button type="button" onClick={() => toggleDuty(myResponder.id, myResponder.availabilityStatus)} className="rounded-xl bg-[#7025C8] px-4 py-2 font-bold text-white cursor-pointer">
                  {myResponder.availabilityStatus === 'AVAILABLE' ? 'Switch Off Duty' : 'Go Available On Standby'}
                </button>
              </div>
            )}
          </div>
        )}

        {(section === 'assignments' || section === 'available-requests' || section === 'history' || section === 'notifications') && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#24123B] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#7025C8]" />
                {section === 'history' ? 'Completed Response History' : section === 'notifications' ? 'Dispatch Alerts' : `Emergency Stabilization Alerts (${filteredAssignments.length})`}
              </h2>
              {filteredAssignments.length === 0 ? (
                <p className="text-xs text-slate-500">No emergency stabilization alerts assigned to you currently.</p>
              ) : (
                filteredAssignments.map((a) => (
                  <div key={a.id} className="rounded-xl border border-slate-200 p-4 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-[#24123B]">Alert #{a.id.slice(0, 8).toUpperCase()}</p>
                      <p className="text-slate-600 mt-0.5">{a.notes || 'Pre-ambulance stabilization dispatch'}</p>
                    </div>
                    <span className="font-bold text-[#7025C8]">{a.status}</span>
                  </div>
                ))
              )}
            </div>
            {section === 'assignments' && <RapidIDScanner />}
          </div>
        )}

        {section === 'availability' && myResponder && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
            <h2 className="text-base font-bold text-[#24123B]">Standby Availability</h2>
            <p className="text-slate-600">Territory: <strong>{myResponder.territory}</strong> · Current Status: <strong>{myResponder.availabilityStatus}</strong></p>
            <button type="button" onClick={() => toggleDuty(myResponder.id, myResponder.availabilityStatus)} className="rounded-xl bg-[#7025C8] px-5 py-2.5 font-bold text-white cursor-pointer">
              {myResponder.availabilityStatus === 'AVAILABLE' ? 'Go Off Duty' : 'Go Available'}
            </button>
          </div>
        )}

        {(section === 'profile' || section === 'qualifications' || section === 'training' || section === 'settings') && myResponder && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
            <h2 className="text-base font-bold text-[#24123B]">
              {section === 'qualifications' ? 'Verified Clinical Qualifications' : section === 'training' ? 'Pre-Hospital Training Records' : section === 'settings' ? 'Responder Alert Preferences' : 'Verified Credential Profile'}
            </h2>
            <p><strong>Name:</strong> {myResponder.fullName}</p>
            <p><strong>Qualification:</strong> {myResponder.qualification}</p>
            <p><strong>Licence Ref:</strong> {myResponder.licenceRef}</p>
            <p><strong>Verification Status:</strong> {myResponder.verificationStatus}</p>
            <p><strong>Phone:</strong> {myResponder.phone}</p>
          </div>
        )}
      </div>
    </DashboardShell>
  );
};
