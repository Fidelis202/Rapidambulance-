import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ambulance,
  ArrowLeft,
  ArrowRight,
  Baby,
  Bell,
  Brain,
  Building2,
  CheckCircle2,
  Clock,
  Crosshair,
  HeartPulse,
  HelpCircle,
  History,
  LayoutDashboard,
  MapPin,
  Minus,
  PhoneCall,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserPlus,
  Users,
  Wind,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { useRapidSocket } from '../hooks/useSocket.ts';
import { useOnlineStatus } from '../hooks/usePWA.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { LiveTrackingMap } from './RapidMap.tsx';
import { RapidIDCard } from './ecosystem/RapidIDCard.tsx';
import { FamilyCirclePanel } from './ecosystem/FamilyCirclePanel.tsx';
import { RapidCareMembershipPanel } from './ecosystem/RapidCareMembershipPanel.tsx';
import { RapidAssistWidget } from './ecosystem/RapidAssistWidget.tsx';
import { LowNetworkChannelsPanel } from './ecosystem/LowNetworkChannelsPanel.tsx';
import {
  EMERGENCY_CATEGORIES,
  WORKFLOW_STEPS,
  type AmbulanceRecord,
  type EmergencyRequest,
  type HospitalRecord,
  type IncidentEventRecord,
} from '../types/rapid.ts';

interface PatientPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type PatientSection =
  | 'overview'
  | 'sos'
  | 'my-emergencies'
  | 'track'
  | 'hospitals'
  | 'transport'
  | 'contacts'
  | 'dependants'
  | 'profile'
  | 'history'
  | 'payments'
  | 'notifications'
  | 'support'
  | 'account'
  | 'settings';

const VISUAL_CATEGORIES: Array<{
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { label: 'Road accident', shortLabel: 'Road Accident', icon: Ambulance },
  { label: 'Cardiac emergency', shortLabel: 'Medical Emergency', icon: HeartPulse },
  { label: 'Maternity emergency', shortLabel: 'Maternity Emergency', icon: Baby },
  { label: 'Breathing difficulty', shortLabel: 'Breathing Difficulty', icon: Wind },
  { label: 'Stroke symptoms', shortLabel: 'Stroke Symptoms', icon: Brain },
  { label: 'Other or unknown emergency', shortLabel: 'Other Emergency', icon: AlertCircle },
];

export const PatientPortal: React.FC<PatientPortalProps> = ({ pathname, onNavigate }) => {
  const { user } = useAuth();
  const { portalSearchQuery, setNavigationGuard } = useNavigation();
  const isOnline = useOnlineStatus();

  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/patient/dashboard';
  const section: PatientSection = cleanPath.startsWith('/patient/emergencies/request')
    ? 'sos'
    : cleanPath.startsWith('/patient/emergencies')
      ? 'my-emergencies'
      : cleanPath.startsWith('/patient/track')
        ? 'track'
        : cleanPath.startsWith('/patient/hospitals')
          ? 'hospitals'
          : cleanPath.startsWith('/patient/transport')
            ? 'transport'
            : cleanPath.startsWith('/patient/contacts')
              ? 'contacts'
              : cleanPath.startsWith('/patient/dependants')
                ? 'dependants'
                : cleanPath.startsWith('/patient/profile')
                  ? 'profile'
                  : cleanPath.startsWith('/patient/history')
                    ? 'history'
                    : cleanPath.startsWith('/patient/payments')
                      ? 'payments'
                      : cleanPath.startsWith('/patient/notifications')
                        ? 'notifications'
                        : cleanPath.startsWith('/patient/support')
                          ? 'support'
                          : cleanPath.startsWith('/patient/account')
                            ? 'account'
                            : cleanPath.startsWith('/patient/settings')
                              ? 'settings'
                              : 'overview';

  const [sosStep, setSosStep] = useState<1 | 2 | 3>(1);
  const [category, setCategory] = useState<string>('Road accident');
  const [patientCount, setPatientCount] = useState(1);
  const [callerName, setCallerName] = useState(user?.fullName || '');
  const [callerPhone, setCallerPhone] = useState(user?.phone || '');
  const [addressText, setAddressText] = useState('');
  const [landmark, setLandmark] = useState('');
  const [description, setDescription] = useState('');
  const [paymentCoverage, setPaymentCoverage] = useState<'POST_SERVICE' | 'CORPORATE' | 'SPONSORED'>('POST_SERVICE');
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({ lat: 6.4541, lng: 3.4284 });
  const [gpsNotice, setGpsNotice] = useState('');
  const [sosSubmitting, setSosSubmitting] = useState(false);
  const [sosError, setSosError] = useState<string | null>(null);
  const [sosSuccessRef, setSosSuccessRef] = useState<string | null>(null);

  const [transportForm, setTransportForm] = useState({
    pickupAddress: '',
    destinationNotes: '',
    transferType: 'Inter-hospital transfer',
    contactPhone: user?.phone || '',
  });
  const [transportMsg, setTransportMsg] = useState<string | null>(null);

  const [trackRef, setTrackRef] = useState('');
  const [trackingToken, setTrackingToken] = useState('');
  const [trackedData, setTrackedData] = useState<{
    emergency: EmergencyRequest;
    ambulance: AmbulanceRecord | null;
    crew: Array<{ id: string; fullName: string; roleType: string; rating: number }>;
    hospital: HospitalRecord | null;
    events: IncidentEventRecord[];
  } | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);

  const [hospitals, setHospitals] = useState<HospitalRecord[]>([]);
  const [hospitalsLoading, setHospitalsLoading] = useState(false);

  const [profileLoading, setProfileLoading] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [phoneProfile, setPhoneProfile] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [contacts, setContacts] = useState<Array<{ name: string; relationship: string; phone: string }>>([]);
  const [dependants, setDependants] = useState<Array<{ name: string; age: string; bloodGroup?: string }>>([]);
  const [history, setHistory] = useState<EmergencyRequest[]>([]);

  const [prefs, setPrefs] = useState(() => {
    if (typeof window === 'undefined') return { smsAlerts: true, liveShareWithKin: true, ndpaConsent: true };
    try {
      const saved = window.localStorage.getItem('ra_patient_prefs');
      return saved ? JSON.parse(saved) : { smsAlerts: true, liveShareWithKin: true, ndpaConsent: true };
    } catch {
      return { smsAlerts: true, liveShareWithKin: true, ndpaConsent: true };
    }
  });

  // Protect unsaved SOS multi-step form if location/details have started
  useEffect(() => {
    if (section === 'sos' && (sosStep > 1 || addressText.trim().length > 3) && !sosSubmitting) {
      setNavigationGuard(
        'You have an in-progress Emergency SOS request. Leaving this page will pause submission—dial 112 immediately if urgent.',
      );
    } else {
      setNavigationGuard(null);
    }
    return () => setNavigationGuard(null);
  }, [addressText, section, setNavigationGuard, sosStep, sosSubmitting]);

  const loadTrackedEmergency = useCallback(async (refCode: string, tok = trackingToken) => {
    const clean = refCode.trim();
    if (!clean) return;
    setTrackLoading(true);
    setTrackError(null);
    try {
      const qs = tok ? `?token=${encodeURIComponent(tok)}` : '';
      const res = await authFetch(`/api/v1/emergencies/${encodeURIComponent(clean)}${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setTrackError(data.error || 'Emergency reference not found or unauthorised');
        setTrackedData(null);
      } else {
        setTrackedData(data);
      }
    } catch {
      setTrackError('Network error loading trip status.');
    } finally {
      setTrackLoading(false);
    }
  }, [trackingToken]);

  useEffect(() => {
    setProfileLoading(true);
    authFetch('/api/v1/patient/profile')
      .then((r) => r.json())
      .then((data) => {
        if (data.user) {
          setPhoneProfile(data.user.phone || '');
          if (!callerPhone && data.user.phone) setCallerPhone(data.user.phone);
          if (!callerName && data.user.fullName) setCallerName(data.user.fullName);
          if (!transportForm.contactPhone && data.user.phone) {
            setTransportForm((p) => ({ ...p, contactPhone: data.user.phone }));
          }
        }
        if (data.profile) {
          setBloodGroup(data.profile.bloodGroup || '');
          setAllergies(data.profile.allergies || '');
          setChronicConditions(data.profile.chronicConditions || '');
          setContacts(Array.isArray(data.profile.emergencyContactsJson) ? data.profile.emergencyContactsJson : []);
          setDependants(Array.isArray(data.profile.dependantsJson) ? data.profile.dependantsJson : []);
        }
        const hist = Array.isArray(data.history) ? (data.history as EmergencyRequest[]) : [];
        setHistory(hist);
        if (hist.length > 0 && !trackRef) {
          setTrackRef(hist[0].referenceCode);
          loadTrackedEmergency(hist[0].referenceCode);
        }
      })
      .catch(() => {})
      .finally(() => setProfileLoading(false));
  }, []);

  useEffect(() => {
    if (section === 'hospitals' && hospitals.length === 0) {
      setHospitalsLoading(true);
      authFetch('/api/v1/hospitals')
        .then((r) => r.json())
        .then((data) => setHospitals(data.hospitals ?? []))
        .catch(() => {})
        .finally(() => setHospitalsLoading(false));
    }
  }, [hospitals.length, section]);

  useRapidSocket(
    section === 'track' && trackedData ? 'emergency' : 'none',
    trackedData?.emergency.referenceCode,
    (evt) => {
      if (evt.startsWith('emergency:') || evt.startsWith('assignment:') || evt === 'gps:updated') {
        loadTrackedEmergency(trackRef);
      }
    },
    trackingToken,
  );

  const detectGpsLocation = () => {
    if (!navigator.geolocation) {
      setGpsNotice('Browser GPS unavailable. Enter street address or landmark.');
      return;
    }
    setGpsNotice('Acquiring GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsNotice(`GPS locked (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}).`);
      },
      () => {
        setGpsNotice('Location permission declined. Enter street address or landmark below.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleSubmitSos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setSosError('You appear to be offline. Call Nigeria Emergency 112 immediately.');
      return;
    }
    setSosSubmitting(true);
    setSosError(null);
    try {
      const res = await authFetch('/api/v1/emergencies', {
        method: 'POST',
        body: JSON.stringify({
          callerName: callerName.trim() || user?.fullName || 'Patient Caller',
          callerPhone: callerPhone.trim(),
          category,
          patientCount,
          addressText: addressText.trim(),
          landmark: landmark.trim(),
          description: description.trim(),
          lat: coords.lat,
          lng: coords.lng,
          paymentCoverage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSosError(data.error || 'Could not confirm receipt. Call 112 if urgent.');
      } else {
        const ref = data.emergency.referenceCode as string;
        const tok = (data.trackingToken as string) || '';
        setSosSuccessRef(ref);
        setTrackRef(ref);
        setTrackingToken(tok);
        setHistory((prev) => [data.emergency, ...prev]);
        setSosStep(1);
        setNavigationGuard(null);
        await loadTrackedEmergency(ref, tok);
        onNavigate('/patient/track');
      }
    } catch {
      setSosError('Connection failed before confirmation. Call 112 immediately.');
    } finally {
      setSosSubmitting(false);
    }
  };

  const handleBookTransport = async (e: React.FormEvent) => {
    e.preventDefault();
    setTransportMsg(null);
    const res = await authFetch('/api/v1/emergencies', {
      method: 'POST',
      body: JSON.stringify({
        callerName: user?.fullName || 'Patient Transfer Request',
        callerPhone: transportForm.contactPhone || callerPhone || '+2348000000000',
        category: transportForm.transferType,
        patientCount: 1,
        addressText: transportForm.pickupAddress,
        landmark: '',
        description: `Scheduled Medical Transport -> ${transportForm.destinationNotes}`,
        lat: coords.lat,
        lng: coords.lng,
        paymentCoverage: 'POST_SERVICE',
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setHistory((prev) => [data.emergency, ...prev]);
      setTrackRef(data.emergency.referenceCode);
      setTrackingToken(data.trackingToken || '');
      setTransportMsg(`Medical transport logged under reference ${data.emergency.referenceCode}.`);
      setTransportForm((p) => ({ ...p, pickupAddress: '', destinationNotes: '' }));
    } else {
      setTransportMsg(data.error || 'Could not schedule transport.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg('');
    const res = await authFetch('/api/v1/patient/profile', {
      method: 'PUT',
      body: JSON.stringify({
        phone: phoneProfile,
        bloodGroup,
        allergies,
        chronicConditions,
        emergencyContactsJson: contacts,
        dependantsJson: dependants,
      }),
    });
    if (res.ok) {
      setSavedMsg('Saved securely under NDPA 2023 consent.');
    }
  };

  const savePrefs = (next: typeof prefs) => {
    setPrefs(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ra_patient_prefs', JSON.stringify(next));
    }
    setSavedMsg('Account notification and privacy preferences updated.');
  };

  const firstName = user?.fullName?.split(' ')[0] || 'Patient';
  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/patient/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'sos', path: '/patient/emergencies/request', label: 'Request Ambulance', icon: AlertCircle },
    { id: 'my-emergencies', path: '/patient/emergencies', label: 'My Emergencies', icon: Activity, badge: history.filter((h) => !['CLOSED', 'CANCELLED'].includes(h.status)).length || undefined },
    { id: 'track', path: '/patient/track', label: 'Track Ambulance', icon: MapPin },
    { id: 'hospitals', path: '/patient/hospitals', label: 'Find Hospitals', icon: Building2 },
    { id: 'transport', path: '/patient/transport', label: 'Medical Transport', icon: Ambulance },
    { id: 'contacts', path: '/patient/contacts', label: 'Emergency Contacts', icon: PhoneCall },
    { id: 'dependants', path: '/patient/dependants', label: 'Family and Dependants', icon: Users },
    { id: 'profile', path: '/patient/profile', label: 'Medical Profile', icon: Stethoscope },
    { id: 'history', path: '/patient/history', label: 'Booking History', icon: History, badge: history.length || undefined },
    { id: 'payments', path: '/patient/payments', label: 'Payments and Receipts', icon: Receipt },
    { id: 'notifications', path: '/patient/notifications', label: 'Notifications', icon: Bell },
    { id: 'support', path: '/patient/support', label: 'Help and Support', icon: HelpCircle },
    { id: 'account', path: '/patient/account', label: 'My Profile', icon: UserCheck },
    { id: 'settings', path: '/patient/settings', label: 'Settings', icon: Settings },
  ];

  const pageTitles: Record<PatientSection, { title: string; subtitle: string }> = {
    overview: {
      title: `Hello, ${firstName}`,
      subtitle: 'Emergency SOS access, live ambulance tracking, and family medical readiness',
    },
    sos: {
      title: 'Request Emergency Ambulance (SOS)',
      subtitle: '3-step priority dispatch · Never blocked by registration or payment authorisation',
    },
    'my-emergencies': {
      title: 'My Emergency Requests',
      subtitle: 'Track active and recent emergency incidents linked strictly to your account',
    },
    track: {
      title: 'Live Trip Tracking',
      subtitle: 'Authorised telemetry for your emergency requests only',
    },
    hospitals: {
      title: 'Find Verified Hospitals',
      subtitle: 'Live ICU, general ER, maternity, and neonatal availability across Nigeria',
    },
    transport: {
      title: 'Scheduled Medical Transport',
      subtitle: 'Non-critical hospital discharges and inter-facility clinical transfers',
    },
    contacts: {
      title: 'Emergency Contacts',
      subtitle: 'Next-of-kin alert contacts notified during active dispatches',
    },
    dependants: {
      title: 'Family and Dependants',
      subtitle: 'Manage covered dependants and clinical summaries for rapid triage',
    },
    profile: {
      title: 'Personal Medical Profile',
      subtitle: 'Voluntary blood group, allergies & chronic conditions · NDPA 2023 protected',
    },
    history: {
      title: 'Emergency & Booking History',
      subtitle: 'Audit record of your own emergency requests and dispatches',
    },
    payments: {
      title: 'Payments and Receipts',
      subtitle: 'Post-service billing notices, corporate retainers, and trip coverage status',
    },
    notifications: {
      title: 'Notifications & Alerts',
      subtitle: 'Live dispatch status updates and medical profile reminders',
    },
    support: {
      title: 'Help and Support',
      subtitle: 'Nigeria emergency guidance, 112 escalation, and responder care standards',
    },
    account: {
      title: 'My Account Profile',
      subtitle: 'Personal identity and contact details for your Patient Portal',
    },
    settings: {
      title: 'Account Settings',
      subtitle: 'SMS notifications, next-of-kin sharing, and NDPA 2023 consent',
    },
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredHistory = useMemo(
    () =>
      q
        ? history.filter(
            (h) =>
              h.referenceCode.toLowerCase().includes(q) ||
              h.category.toLowerCase().includes(q) ||
              h.addressText.toLowerCase().includes(q),
          )
        : history,
    [history, q],
  );

  const filteredHospitals = useMemo(
    () =>
      q
        ? hospitals.filter(
            (h) =>
              h.name.toLowerCase().includes(q) ||
              h.territory.toLowerCase().includes(q) ||
              h.address.toLowerCase().includes(q),
          )
        : hospitals,
    [hospitals, q],
  );

  const em = trackedData?.emergency ?? null;
  const amb = trackedData?.ambulance ?? null;
  const currentStepIdx = em ? WORKFLOW_STEPS.findIndex((s) => s.key === em.status) : -1;
  const gpsAgeMinutes = amb?.gpsUpdatedAt
    ? Math.round((Date.now() - new Date(amb.gpsUpdatedAt).getTime()) / 60000)
    : null;

  const activeEmergenciesCount = history.filter((h) => !['CLOSED', 'CANCELLED'].includes(h.status)).length;
  const notifCount = activeEmergenciesCount + (trackedData?.events.length ? 1 : 0);

  return (
    <DashboardShell
      portalId="patient"
      portalLabel="Patient Portal"
      pageTitle={pageTitles[section].title}
      pageSubtitle={pageTitles[section].subtitle}
      detailLabel={section === 'track' && em ? em.referenceCode : undefined}
      navItems={navItems}
      activeNavId={section}
      notificationCount={notifCount}
      badges={{
        'my-emergencies': activeEmergenciesCount || undefined,
        history: history.length || undefined,
      }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      headerAction={
        <button
          type="button"
          onClick={() => {
            setSosStep(1);
            onNavigate('/patient/emergencies/request');
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E53935] hover:bg-red-700 px-3.5 py-2 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
        >
          <PhoneCall className="w-3.5 h-3.5" />
          Emergency SOS
        </button>
      }
      sidebarFooterNote="Strictly isolated to your own medical profile, dependants, and trip records."
    >
      {section === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-between space-y-5">
            <div>
              <p className="text-xs font-semibold text-slate-500">Immediate Emergency Access</p>
              <h2 className="text-xl font-bold text-[#24123B] mt-1">How can we help you today?</h2>
              <button
                type="button"
                onClick={() => {
                  setSosStep(1);
                  onNavigate('/patient/emergencies/request');
                }}
                className="mt-4 w-full rounded-2xl bg-[#E53935] hover:bg-red-700 text-white p-5 flex items-center justify-between gap-4 shadow-sm transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                    <AlertCircle className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <p className="text-base font-extrabold leading-tight">Emergency SOS</p>
                    <p className="text-xs text-white/90 mt-0.5">Get an ambulance now · Zero barriers</p>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 shrink-0" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/patient/emergencies/request')}
                className="rounded-xl bg-[#F4F0FA] hover:border-[#7025C8] border border-transparent p-3.5 text-left transition-colors cursor-pointer"
              >
                <Ambulance className="w-5 h-5 text-[#7025C8] mb-2" />
                <p className="text-xs font-bold text-[#24123B]">Book Ambulance</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Step-guided dispatch</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/patient/track')}
                className="rounded-xl bg-[#F4F0FA] hover:border-[#7025C8] border border-transparent p-3.5 text-left transition-colors cursor-pointer"
              >
                <MapPin className="w-5 h-5 text-[#7025C8] mb-2" />
                <p className="text-xs font-bold text-[#24123B]">Track My Trip</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Live unit & ETA</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/patient/profile')}
                className="rounded-xl bg-[#F4F0FA] hover:border-[#7025C8] border border-transparent p-3.5 text-left transition-colors cursor-pointer"
              >
                <Stethoscope className="w-5 h-5 text-[#7025C8] mb-2" />
                <p className="text-xs font-bold text-[#24123B]">Medical Profile</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Blood group & allergies</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/patient/hospitals')}
                className="rounded-xl bg-[#F4F0FA] hover:border-[#7025C8] border border-transparent p-3.5 text-left transition-colors cursor-pointer"
              >
                <Activity className="w-5 h-5 text-[#7025C8] mb-2" />
                <p className="text-xs font-bold text-[#24123B]">Find Hospitals</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Verified ER bed list</p>
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Blood Group</p>
                <p className="text-2xl font-bold text-[#7025C8] tabular-nums mt-1">{bloodGroup || 'Not Set'}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Emergency Contacts</p>
                <p className="text-2xl font-bold text-[#24123B] tabular-nums mt-1">{contacts.length}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Dependants</p>
                <p className="text-2xl font-bold text-[#24123B] tabular-nums mt-1">{dependants.length}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Your Trips</p>
                <p className="text-2xl font-bold text-[#168A50] tabular-nums mt-1">{history.length}</p>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[#24123B]">Latest Tracked Emergency</h3>
                  <p className="text-xs text-slate-500">Scoped strictly to emergencies linked to your account</p>
                </div>
                {em && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/patient/track')}
                    className="rounded-xl bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#5c1da8] cursor-pointer"
                  >
                    Open Live Map
                  </button>
                )}
              </div>

              {em ? (
                <div className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <p className="text-slate-500">Reference</p>
                    <p className="font-mono font-bold text-[#7025C8] mt-0.5">{em.referenceCode}</p>
                    <p className="text-[#24123B] font-semibold mt-0.5">{em.category}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Assigned Unit & ETA</p>
                    <p className="font-bold text-[#24123B] mt-0.5">{amb ? amb.unitCode : 'Matching Unit'}</p>
                    <p className="text-[#7025C8] font-semibold tabular-nums mt-0.5">
                      {em.etaMinutes ? `ETA: ${em.etaMinutes} min` : em.status.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Destination Hospital</p>
                    <p className="font-bold text-[#24123B] mt-0.5">{trackedData?.hospital?.name || 'Confirming ER Bay'}</p>
                    <p className="text-slate-600 mt-0.5">{em.addressText}</p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">No active emergencies linked to your account yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {section === 'sos' && (
        <div className="max-w-4xl bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="bg-[#24123B] text-white px-6 py-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-purple-200">Priority Emergency Dispatch · Zero Barriers</p>
              <h2 className="text-xl font-bold mt-0.5">Request Ambulance</h2>
            </div>
            <a
              href="tel:112"
              className="inline-flex items-center gap-2 rounded-xl bg-[#E53935] px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Nigeria Emergency: 112
            </a>
          </div>

          <div className="px-6 py-4 bg-[#F4F0FA]/60 border-b border-slate-200 grid grid-cols-3 gap-3">
            {[
              { step: 1, label: 'Details' },
              { step: 2, label: 'Location' },
              { step: 3, label: 'Confirm' },
            ].map((s) => {
              const active = sosStep === s.step;
              const completed = sosStep > s.step;
              return (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setSosStep(s.step as 1 | 2 | 3)}
                  className="flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center tabular-nums shrink-0 ${
                      active
                        ? 'bg-[#7025C8] text-white'
                        : completed
                          ? 'bg-[#168A50] text-white'
                          : 'bg-white border border-slate-300 text-slate-500'
                    }`}
                  >
                    {completed ? '✓' : s.step}
                  </span>
                  <span className={`text-xs font-bold ${active ? 'text-[#24123B]' : 'text-slate-500'}`}>{s.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmitSos} className="p-6 space-y-6">
            {sosError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[#E53935] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">{sosError}</p>
                  <p className="text-xs mt-1">Never wait if connectivity fails — dial 112 immediately.</p>
                </div>
              </div>
            )}

            {sosStep === 1 && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-[#24123B] mb-3">What is the emergency?</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {VISUAL_CATEGORIES.map((item) => {
                      const Icon = item.icon;
                      const selected = category === item.label;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => setCategory(item.label)}
                          className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer flex flex-col items-start gap-2.5 ${
                            selected
                              ? 'bg-[#F4F0FA] border-[#7025C8] ring-1 ring-[#7025C8]'
                              : 'bg-white border-slate-200 hover:border-[#7025C8]/60'
                          }`}
                        >
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${selected ? 'bg-[#7025C8] text-white' : 'bg-[#F4F0FA] text-[#7025C8]'}`}>
                            <Icon className="w-5 h-5" />
                          </div>
                          <span className="text-xs font-bold text-[#24123B]">{item.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-4">
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Or choose specific category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
                    >
                      {EMERGENCY_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-[#24123B] mb-2">Number of patients</label>
                  <div className="inline-flex items-center gap-6 rounded-2xl border border-slate-200 bg-slate-50 px-5 py-3">
                    <button type="button" onClick={() => setPatientCount((c) => Math.max(1, c - 1))} className="w-9 h-9 rounded-xl bg-white border border-slate-300 flex items-center justify-center cursor-pointer">
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-lg font-extrabold text-[#24123B] tabular-nums w-8 text-center">{patientCount}</span>
                    <button type="button" onClick={() => setPatientCount((c) => Math.min(50, c + 1))} className="w-9 h-9 rounded-xl bg-white border border-slate-300 flex items-center justify-center cursor-pointer">
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button type="button" onClick={() => setSosStep(2)} className="inline-flex items-center gap-2 rounded-xl bg-[#7025C8] px-6 py-3 text-sm font-bold text-white hover:bg-[#5c1da8] cursor-pointer">
                    Continue to Location
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {sosStep === 2 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-[#24123B]">Pickup Street Address / Location *</label>
                  <button type="button" onClick={detectGpsLocation} className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7025C8] hover:underline cursor-pointer">
                    <Crosshair className="w-3.5 h-3.5" />
                    Use Device GPS
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="e.g. 24 Admiralty Way, Lekki Phase 1, Lagos"
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                {gpsNotice && <p className="text-xs text-slate-600">{gpsNotice}</p>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input placeholder="Nearest Landmark" value={landmark} onChange={(e) => setLandmark(e.target.value)} className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                  <input placeholder="Clinical Notes (Optional)" value={description} onChange={(e) => setDescription(e.target.value)} className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button type="button" onClick={() => setSosStep(1)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 cursor-pointer">
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <button type="button" onClick={() => setSosStep(3)} className="inline-flex items-center gap-2 rounded-xl bg-[#7025C8] px-6 py-3 text-sm font-bold text-white cursor-pointer">
                    Continue to Confirm <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {sosStep === 3 && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Caller Phone Number *</label>
                    <input type="tel" required placeholder="+234 803 000 0000" value={callerPhone} onChange={(e) => setCallerPhone(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Patient / Caller Name</label>
                    <input type="text" value={callerName} onChange={(e) => setCallerName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                  </div>
                </div>
                {!addressText && (
                  <input required placeholder="Street Address *" value={addressText} onChange={(e) => setAddressText(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                )}
                <select value={paymentCoverage} onChange={(e) => setPaymentCoverage(e.target.value as 'POST_SERVICE' | 'CORPORATE' | 'SPONSORED')} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white">
                  <option value="POST_SERVICE">Post-Service / Direct Billing</option>
                  <option value="CORPORATE">Corporate / Employer Retainer</option>
                  <option value="SPONSORED">Sponsored / Subsidy Request</option>
                </select>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                  <button type="button" onClick={() => setSosStep(2)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 cursor-pointer">
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <button type="submit" disabled={sosSubmitting} className="inline-flex items-center gap-2 rounded-xl bg-[#E53935] px-6 py-3 text-sm font-bold text-white hover:bg-red-700 cursor-pointer">
                    <AlertCircle className="w-4 h-4" />
                    {sosSubmitting ? 'Dispatching...' : 'Dispatch Emergency Request Now'}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      {section === 'my-emergencies' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#24123B]">Active & Recent Emergencies ({filteredHistory.length})</h2>
              <p className="text-xs text-slate-500 mt-0.5">Select any incident to inspect live map telemetry and dispatch status.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSosStep(1);
                onNavigate('/patient/emergencies/request');
              }}
              className="rounded-xl bg-[#E53935] px-4 py-2 text-xs font-bold text-white hover:bg-red-700 cursor-pointer"
            >
              + New Emergency SOS
            </button>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 text-xs text-slate-500">
              No matching emergencies recorded under your account yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredHistory.map((h) => (
                <div key={h.id} className="bg-white rounded-2xl border border-slate-200 p-5 text-xs space-y-2.5">
                  <div className="flex items-center justify-between font-bold">
                    <span className="font-mono text-[#7025C8]">{h.referenceCode} · {h.priority}</span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#7025C8]">{h.status.replace(/_/g, ' ')}</span>
                  </div>
                  <p className="text-sm font-bold text-[#24123B]">{h.category}</p>
                  <p className="text-slate-600">{h.addressText}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <span className="text-slate-500 tabular-nums">{new Date(h.createdAt).toLocaleString()}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTrackRef(h.referenceCode);
                        loadTrackedEmergency(h.referenceCode);
                        onNavigate('/patient/track');
                      }}
                      className="text-[#7025C8] font-bold hover:underline cursor-pointer"
                    >
                      Track Live Map →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'track' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#24123B]">Track Your Emergency Request</h2>
              <p className="text-xs text-slate-500 mt-0.5">Real-time route telemetry for emergencies owned by your account.</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadTrackedEmergency(trackRef);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={trackRef}
                onChange={(e) => setTrackRef(e.target.value)}
                placeholder="Your Reference (e.g. RA-12345)"
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono uppercase"
              />
              <button type="submit" className="rounded-xl bg-[#7025C8] px-4 py-2 text-xs font-bold text-white cursor-pointer">
                Track Trip
              </button>
            </form>
          </div>

          {sosSuccessRef && em?.referenceCode === sosSuccessRef && (
            <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/30 p-3.5 text-sm text-[#168A50] flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span><strong>Confirmed by Command Centre:</strong> Emergency <strong>{sosSuccessRef}</strong> is logged and active.</span>
            </div>
          )}

          {trackLoading && <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">Loading telemetry...</div>}
          {trackError && <div className="bg-white rounded-2xl border border-red-200 p-5 text-sm text-red-700">{trackError}</div>}

          {em && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-6">
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <span className="text-xs font-mono font-bold text-[#7025C8]">{em.referenceCode}</span>
                      <h3 className="text-lg font-bold text-[#24123B]">{em.category} · {em.priority}</h3>
                    </div>
                    <span className="text-xs font-bold px-3 py-1 rounded-lg bg-[#F4F0FA] text-[#7025C8]">
                      {em.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <LiveTrackingMap emergency={em} ambulance={amb} hospital={trackedData?.hospital ?? null} />

                  {amb && (
                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-slate-100 pt-4">
                      <div><p className="text-slate-500">Ambulance</p><p className="font-bold text-[#24123B] mt-0.5">{amb.unitCode}</p></div>
                      <div><p className="text-slate-500">Operator</p><p className="font-semibold text-[#24123B] mt-0.5">{amb.providerName || 'RapidAmbulance Fleet'}</p></div>
                      <div><p className="text-slate-500">ETA</p><p className="font-bold text-[#7025C8] tabular-nums mt-0.5">{em.etaMinutes ? `${em.etaMinutes} min` : 'Calculating'}</p></div>
                      <div>
                        <p className="text-slate-500">GPS</p>
                        <p className="font-semibold tabular-nums mt-0.5 text-[#168A50]">
                          {gpsAgeMinutes !== null ? (gpsAgeMinutes > 5 ? `Stale (${gpsAgeMinutes}m)` : 'Live Verified') : 'Awaiting GPS'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <h3 className="text-sm font-bold text-[#24123B] mb-3">Status Workflow</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {WORKFLOW_STEPS.slice(0, 8).map((step, idx) => (
                      <div key={step.key} className={`rounded-xl p-2.5 border text-xs ${currentStepIdx >= idx ? 'bg-[#7025C8] text-white border-[#7025C8]' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>
                        <p className="font-mono text-[10px] opacity-80">0{idx + 1}</p>
                        <p className="font-semibold mt-0.5">{step.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="text-sm font-bold text-[#24123B] mb-3">Incident Audit Trail</h3>
                <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {trackedData?.events.map((ev) => (
                    <div key={ev.id} className="text-xs border-b border-slate-100 pb-2.5 last:border-0">
                      <p className="font-semibold text-[#24123B]">{ev.eventType.replace(/_/g, ' ')}</p>
                      <p className="text-slate-600 mt-0.5">{ev.notes}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'hospitals' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#24123B]">Verified Emergency Hospitals ({filteredHospitals.length})</h2>
              <p className="text-xs text-slate-500 mt-0.5">Live ICU, General ER, Maternity, and Neonatal bed counts across Nigeria.</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/patient/emergencies/request')}
              className="rounded-xl bg-[#E53935] px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              Request Dispatch
            </button>
          </div>
          {hospitalsLoading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
              Loading hospital directory...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredHospitals.map((h) => (
                <div key={h.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#24123B]">{h.name}</h3>
                      <p className="text-slate-500 mt-0.5">{h.address} · {h.territory}</p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-lg font-bold ${h.receivingStatus === 'RECEIVING' ? 'bg-[#ECFDF5] text-[#168A50]' : 'bg-amber-50 text-[#B45309]'}`}>
                      {h.receivingStatus}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
                    <div className="rounded-lg bg-[#ECFDF5] p-2"><p className="text-slate-500">ICU</p><p className="font-bold text-[#14532D]">{h.icuBedsAvailable}</p></div>
                    <div className="rounded-lg bg-[#EFF6FF] p-2"><p className="text-slate-500">General</p><p className="font-bold text-blue-900">{h.generalBedsAvailable}</p></div>
                    <div className="rounded-lg bg-[#F4F0FA] p-2"><p className="text-slate-500">Maternity</p><p className="font-bold text-[#7025C8]">{h.maternityBedsAvailable}</p></div>
                    <div className="rounded-lg bg-amber-50 p-2"><p className="text-slate-500">Neonatal</p><p className="font-bold text-amber-800">{h.neonatalBedsAvailable}</p></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'transport' && (
        <form onSubmit={handleBookTransport} className="max-w-2xl bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-xs">
          <h2 className="text-base font-bold text-[#24123B]">Book Scheduled / Inter-Facility Medical Transport</h2>
          <p className="text-slate-600">For planned hospital discharges, dialysis transfers, or specialist inter-hospital clinical moves.</p>
          {transportMsg && (
            <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/30 p-3 text-[#168A50] font-semibold">
              {transportMsg}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Transport Type</label>
              <select
                value={transportForm.transferType}
                onChange={(e) => setTransportForm({ ...transportForm, transferType: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"
              >
                <option value="Inter-hospital transfer">Inter-hospital transfer</option>
                <option value="Hospital discharge transport">Hospital discharge transport</option>
                <option value="Neonatal specialist transfer">Neonatal specialist transfer</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Contact Phone *</label>
              <input
                required
                value={transportForm.contactPhone}
                onChange={(e) => setTransportForm({ ...transportForm, contactPhone: e.target.value })}
                placeholder="+234 803 000 0000"
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Pickup Location / Hospital Ward *</label>
            <input
              required
              value={transportForm.pickupAddress}
              onChange={(e) => setTransportForm({ ...transportForm, pickupAddress: e.target.value })}
              placeholder="e.g. LUTH Idi-Araba Surgical Ward, Lagos"
              className="w-full rounded-xl border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Destination Facility & Clinical Notes *</label>
            <textarea
              required
              rows={3}
              value={transportForm.destinationNotes}
              onChange={(e) => setTransportForm({ ...transportForm, destinationNotes: e.target.value })}
              placeholder="Destination hospital, oxygen or stretcher support requirements..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2"
            />
          </div>
          <button type="submit" className="rounded-xl bg-[#7025C8] px-5 py-2.5 font-bold text-white hover:bg-[#5c1da8] cursor-pointer">
            Submit Medical Transport Request
          </button>
        </form>
      )}

      {(section === 'profile' || section === 'contacts' || section === 'dependants' || section === 'account') && (
        <div className="space-y-6">
          <form onSubmit={handleSaveProfile} className="max-w-3xl bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-[#24123B]">{user?.fullName || 'Patient Profile'}</h2>
                <p className="text-xs text-slate-500">{user?.email} · NDPA 2023 Protected Health Record</p>
              </div>
              <ShieldCheck className="w-5 h-5 text-[#168A50]" />
            </div>

            {profileLoading && <p className="text-xs text-slate-500">Loading your profile...</p>}
            {savedMsg && <div className="rounded-xl bg-[#168A50]/10 text-[#168A50] px-4 py-2.5 text-xs font-semibold">{savedMsg}</div>}

            {(section === 'profile' || section === 'account') && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                    <input disabled value={user?.fullName || ''} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Phone</label>
                    <input type="tel" value={phoneProfile} onChange={(e) => setPhoneProfile(e.target.value)} placeholder="+234 800 000 0000" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Blood Group (Voluntary)</label>
                    <select value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
                      <option value="">Not Disclosed</option>
                      {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => <option key={bg} value={bg}>{bg}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Account Role</label>
                    <input disabled value={user?.role || 'PATIENT'} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-[#7025C8]" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Allergies</label>
                    <input type="text" value={allergies} onChange={(e) => setAllergies(e.target.value)} placeholder="e.g. Penicillin, Latex" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Medical Conditions</label>
                    <input type="text" value={chronicConditions} onChange={(e) => setChronicConditions(e.target.value)} placeholder="e.g. Asthma, Hypertension" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </div>
              </>
            )}

            {section === 'contacts' && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-[#24123B]">Emergency Next-of-Kin Contacts</span>
                  <button type="button" onClick={() => setContacts([...contacts, { name: '', relationship: 'Next of Kin', phone: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">
                    <UserPlus className="w-3.5 h-3.5" /> Add Contact
                  </button>
                </div>
                {contacts.length === 0 && <p className="text-xs text-slate-500 mb-2">No emergency contacts added yet.</p>}
                <div className="space-y-2">
                  {contacts.map((c, i) => (
                    <div key={i} className="grid grid-cols-3 gap-2">
                      <input placeholder="Full Name" value={c.name} onChange={(e) => { const copy = [...contacts]; copy[i] = { ...copy[i], name: e.target.value }; setContacts(copy); }} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                      <input placeholder="Relationship" value={c.relationship} onChange={(e) => { const copy = [...contacts]; copy[i] = { ...copy[i], relationship: e.target.value }; setContacts(copy); }} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                      <input placeholder="Phone" value={c.phone} onChange={(e) => { const copy = [...contacts]; copy[i] = { ...copy[i], phone: e.target.value }; setContacts(copy); }} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {section === 'dependants' && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-[#24123B]">Family & Dependant Profiles</span>
                  <button type="button" onClick={() => setDependants([...dependants, { name: '', age: '', bloodGroup: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">
                    <Plus className="w-3.5 h-3.5" /> Add Dependant
                  </button>
                </div>
                {dependants.length === 0 && <p className="text-xs text-slate-500 mb-2">No dependants registered yet.</p>}
                <div className="space-y-2">
                  {dependants.map((d, i) => (
                    <div key={i} className="grid grid-cols-3 gap-2">
                      <input placeholder="Dependant Name" value={d.name} onChange={(e) => { const copy = [...dependants]; copy[i] = { ...copy[i], name: e.target.value }; setDependants(copy); }} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                      <input placeholder="Age" value={d.age} onChange={(e) => { const copy = [...dependants]; copy[i] = { ...copy[i], age: e.target.value }; setDependants(copy); }} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                      <input placeholder="Blood Group" value={d.bloodGroup || ''} onChange={(e) => { const copy = [...dependants]; copy[i] = { ...copy[i], bloodGroup: e.target.value }; setDependants(copy); }} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button type="submit" className="rounded-xl bg-[#7025C8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#5c1da8] cursor-pointer">
              Save Changes
            </button>
          </form>

          {section === 'profile' && <RapidIDCard />}
          {section === 'dependants' && <FamilyCirclePanel />}
        </div>
      )}

      {section === 'history' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h2 className="text-base font-bold text-[#24123B] mb-1">Your Emergency & Trip History</h2>
          <p className="text-xs text-slate-500 mb-4">Only requests belonging to your authenticated account are listed.</p>

          {filteredHistory.length === 0 ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-6 text-xs text-slate-500 flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[#7025C8]" />
              <span>No matching emergency trips recorded under your account yet.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredHistory.map((h) => (
                <div key={h.id} className="rounded-xl border border-slate-200 p-4 text-xs flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between font-bold text-[#24123B]">
                      <span className="font-mono text-[#7025C8]">{h.referenceCode}</span>
                      <span className="px-2 py-0.5 rounded-md bg-[#F4F0FA] text-[#7025C8]">{h.status.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="font-semibold text-[#24123B] mt-1.5">{h.category}</p>
                    <p className="text-slate-600 mt-0.5">{h.addressText}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTrackRef(h.referenceCode);
                      loadTrackedEmergency(h.referenceCode);
                      onNavigate('/patient/track');
                    }}
                    className="text-[#7025C8] font-bold hover:underline text-left cursor-pointer"
                  >
                    View Live Tracking →
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        )}

      {section === 'payments' && (
        <div className="space-y-6">
          <RapidCareMembershipPanel />
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-[#24123B]">Payments & Coverage Receipts</h2>
                <p className="text-slate-500 mt-0.5">Emergency care is always dispatched first; settlement occurs post-service or under retainer coverage.</p>
              </div>
            </div>
            {filteredHistory.length === 0 ? (
              <p className="text-slate-500">No completed or active emergency billing records yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredHistory.map((h) => (
                  <div key={h.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono font-bold text-[#7025C8]">{h.referenceCode} · {h.category}</p>
                      <p className="text-slate-500">{h.addressText}</p>
                    </div>
                    <div className="text-right">
                      <span className="inline-block px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#24123B] font-bold">
                        {h.paymentCoverage?.replace(/_/g, ' ') || 'POST SERVICE'}
                      </span>
                      <p className="text-[11px] text-slate-500 mt-1">{h.status.replace(/_/g, ' ')}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'notifications' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h2 className="text-base font-bold text-[#24123B]">Patient Alerts & Dispatch Notifications</h2>
          {history.length === 0 ? (
            <p className="text-slate-500">No emergency alerts recorded yet. Add blood group and emergency contacts in your Medical Profile so responders can prepare rapidly.</p>
          ) : (
            history.slice(0, 6).map((h) => (
              <div key={h.id} className="rounded-xl bg-[#F4F0FA]/70 border border-[#7025C8]/15 p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[#24123B]">Dispatch Update · {h.referenceCode}</p>
                  <p className="text-slate-600 mt-0.5">Status: {h.status.replace(/_/g, ' ')} at {h.addressText}</p>
                </div>
                <button type="button" onClick={() => onNavigate('/patient/track')} className="text-[#7025C8] font-bold hover:underline cursor-pointer">
                  Open Tracker
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'support' && (
        <div className="space-y-6">
          <RapidAssistWidget onNavigateSos={() => onNavigate('/patient/emergencies/request')} />
          <LowNetworkChannelsPanel />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
              <h2 className="text-base font-bold text-[#24123B]">24/7 Emergency Operations Support</h2>
              <p className="text-slate-600 leading-relaxed">
                Every emergency dispatch request goes straight to our live Nigeria Command Centre. Emergency ambulance requests are never blocked by registration, subscription, or payment gates.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <a href="tel:112" className="rounded-xl bg-[#E53935] px-4 py-2.5 font-bold text-white inline-flex items-center gap-1.5">
                  <PhoneCall className="w-3.5 h-3.5" /> Call Nigeria 112
                </a>
                <button type="button" onClick={() => onNavigate('/patient/emergencies/request')} className="rounded-xl bg-[#7025C8] px-4 py-2.5 font-bold text-white cursor-pointer">
                  Request Ambulance SOS
                </button>
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2.5">
              <h3 className="text-sm font-bold text-[#24123B]">Patient Safety & Privacy</h3>
              <p className="text-slate-600">• Only you and assigned emergency clinicians can view your tracking link or medical notes.</p>
              <p className="text-slate-600">• Medical disclosures (blood group, allergies, chronic conditions) are encrypted and NDPA 2023 protected.</p>
              <p className="text-slate-600">• Hospital availability is updated directly by verified hospital ER teams.</p>
            </div>
          </div>
        </div>
      )}

      {section === 'settings' && (
        <div className="max-w-2xl bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-xs">
          <h2 className="text-base font-bold text-[#24123B]">Patient Portal Preferences</h2>
          {savedMsg && <div className="rounded-xl bg-[#168A50]/10 text-[#168A50] px-4 py-2.5 font-semibold">{savedMsg}</div>}
          <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 cursor-pointer">
            <div>
              <p className="font-bold text-[#24123B]">SMS Dispatch & ETA Alerts</p>
              <p className="text-slate-500">Receive ambulance arrival SMS updates to your verified phone.</p>
            </div>
            <input type="checkbox" checked={prefs.smsAlerts} onChange={(e) => savePrefs({ ...prefs, smsAlerts: e.target.checked })} className="accent-[#7025C8]" />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 cursor-pointer">
            <div>
              <p className="font-bold text-[#24123B]">Auto-notify Emergency Contacts during SOS</p>
              <p className="text-slate-500">Share reference link with listed next of kin when SOS is dispatched.</p>
            </div>
            <input type="checkbox" checked={prefs.liveShareWithKin} onChange={(e) => savePrefs({ ...prefs, liveShareWithKin: e.target.checked })} className="accent-[#7025C8]" />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 cursor-pointer">
            <div>
              <p className="font-bold text-[#24123B]">NDPA 2023 Clinical Data Consent</p>
              <p className="text-slate-500">Allow assigned EMS crew to inspect allergies & blood group during dispatch.</p>
            </div>
            <input type="checkbox" checked={prefs.ndpaConsent} onChange={(e) => savePrefs({ ...prefs, ndpaConsent: e.target.checked })} className="accent-[#7025C8]" />
          </label>
        </div>
      )}
    </DashboardShell>
  );
};
