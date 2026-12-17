import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ambulance,
  ArrowLeft,
  ArrowRight,
  Baby,
  Brain,
  Building2,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  HeartPulse,
  HelpCircle,
  MapPin,
  Minus,
  Package,
  PhoneCall,
  Plus,
  Search,
  ShieldCheck,
  Truck,
  UserPlus,
  Wind,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { useRapidSocket } from '../hooks/useSocket.ts';
import { useOnlineStatus } from '../hooks/usePWA.ts';
import { LiveTrackingMap } from './RapidMap.tsx';
import {
  EMERGENCY_CATEGORIES,
  WORKFLOW_STEPS,
  type AmbulanceRecord,
  type EmergencyRequest,
  type HospitalRecord,
  type IncidentEventRecord,
} from '../types/rapid.ts';

interface PublicPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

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

export const PublicPortal: React.FC<PublicPortalProps> = ({ pathname, onNavigate }) => {
  const isOnline = useOnlineStatus();

  const cleanPath = pathname.split('?')[0].toLowerCase();
  const activeSection: 'home' | 'sos' | 'track' | 'hospitals' | 'services' = cleanPath.startsWith('/emergency/request')
    ? 'sos'
    : cleanPath.startsWith('/track')
      ? 'track'
      : cleanPath.startsWith('/find-hospitals')
        ? 'hospitals'
        : cleanPath.startsWith('/services')
          ? 'services'
          : 'home';

  // Extract optional reference and token from URL (/track/RA-89234?token=...)
  const urlParts = cleanPath.split('/').filter(Boolean);
  const urlRef = activeSection === 'track' && urlParts[1] ? decodeURIComponent(urlParts[1]).toUpperCase() : '';
  const urlToken =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') || '' : '';

  // Guest SOS state (3-step flow)
  const [sosStep, setSosStep] = useState<1 | 2 | 3>(1);
  const [callerName, setCallerName] = useState('');
  const [callerPhone, setCallerPhone] = useState('');
  const [category, setCategory] = useState<string>('Road accident');
  const [patientCount, setPatientCount] = useState(1);
  const [addressText, setAddressText] = useState('');
  const [landmark, setLandmark] = useState('');
  const [description, setDescription] = useState('');
  const [paymentCoverage, setPaymentCoverage] = useState<'POST_SERVICE' | 'CORPORATE' | 'SPONSORED'>('POST_SERVICE');
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({ lat: 6.4541, lng: 3.4284 });
  const [gpsNotice, setGpsNotice] = useState<string>('');
  const [sosSubmitting, setSosSubmitting] = useState(false);
  const [sosError, setSosError] = useState<string | null>(null);
  const [sosSuccessRef, setSosSuccessRef] = useState<string | null>(null);

  // Live Tracking state (strictly requires owner session or trackingToken)
  const [trackRef, setTrackRef] = useState(urlRef || '');
  const [trackingToken, setTrackingToken] = useState(urlToken || '');
  const [trackedData, setTrackedData] = useState<{
    emergency: EmergencyRequest;
    ambulance: AmbulanceRecord | null;
    crew: Array<{ id: string; fullName: string; roleType: string; rating: number }>;
    hospital: HospitalRecord | null;
    events: IncidentEventRecord[];
  } | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);

  // Hospitals Directory state
  const [hospitals, setHospitals] = useState<HospitalRecord[]>([]);
  const [hospSearch, setHospSearch] = useState('');
  const [hospLoading, setHospLoading] = useState(false);
  const [faqOpen, setFaqOpen] = useState<number | null>(0);

  const loadTrackedEmergency = async (refCode: string, tokenVal = trackingToken) => {
    const clean = refCode.trim();
    if (!clean) return;
    setTrackLoading(true);
    setTrackError(null);
    try {
      const qs = tokenVal ? `?token=${encodeURIComponent(tokenVal)}` : '';
      const res = await authFetch(`/api/v1/emergencies/${encodeURIComponent(clean)}${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setTrackError(data.error || 'Authorised tracking token or account sign-in is required to view this emergency.');
        setTrackedData(null);
      } else {
        setTrackedData(data);
      }
    } catch {
      setTrackError('Network error loading tracking status.');
    } finally {
      setTrackLoading(false);
    }
  };

  const loadHospitals = async (query = '') => {
    setHospLoading(true);
    try {
      const res = await fetch(`/api/v1/hospitals${query ? `?q=${encodeURIComponent(query)}` : ''}`);
      const data = await res.json();
      setHospitals(data.hospitals ?? []);
    } catch {
      // handled gracefully
    } finally {
      setHospLoading(false);
    }
  };

  useEffect(() => {
    loadHospitals();
  }, []);

  useEffect(() => {
    if (activeSection === 'track' && urlRef) {
      setTrackRef(urlRef);
      const tokenParam = new URLSearchParams(window.location.search).get('token') || trackingToken;
      if (tokenParam) setTrackingToken(tokenParam);
      loadTrackedEmergency(urlRef, tokenParam);
    }
  }, [activeSection, urlRef]);

  useRapidSocket(
    activeSection === 'track' && trackedData ? 'emergency' : 'none',
    trackedData?.emergency.referenceCode,
    (evt) => {
      if (evt.startsWith('emergency:') || evt.startsWith('assignment:') || evt === 'gps:updated') {
        loadTrackedEmergency(trackRef, trackingToken);
      }
    },
    trackingToken,
  );

  const detectGpsLocation = () => {
    if (!navigator.geolocation) {
      setGpsNotice('Browser GPS unavailable. Please enter your street address or landmark.');
      return;
    }
    setGpsNotice('Acquiring GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsNotice(`GPS locked (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}).`);
      },
      () => {
        setGpsNotice('Location permission declined. Enter your nearest street address or landmark below.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleSubmitSos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setSosError('You appear to be offline. Please call Nigeria National Emergency Number 112 immediately.');
      return;
    }
    setSosSubmitting(true);
    setSosError(null);
    try {
      const res = await authFetch('/api/v1/emergencies', {
        method: 'POST',
        body: JSON.stringify({
          callerName: callerName.trim() || 'Emergency Caller',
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
        setSosError(data.error || 'Could not confirm emergency receipt. Call 112 if urgent.');
      } else {
        const ref = data.emergency.referenceCode as string;
        const tok = (data.trackingToken as string) || '';
        setSosSuccessRef(ref);
        setTrackRef(ref);
        setTrackingToken(tok);
        setSosStep(1);
        await loadTrackedEmergency(ref, tok);
        onNavigate(`/track/${encodeURIComponent(ref)}?token=${encodeURIComponent(tok)}`);
      }
    } catch {
      setSosError('Server connection failed before confirmation. Call 112 immediately.');
    } finally {
      setSosSubmitting(false);
    }
  };

  const gpsAgeMinutes = trackedData?.ambulance?.gpsUpdatedAt
    ? Math.round((Date.now() - new Date(trackedData.ambulance.gpsUpdatedAt).getTime()) / 60000)
    : null;

  if (activeSection === 'sos') {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-[#24123B] text-white px-6 py-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#F4F0FA]/80">Guest Emergency Dispatch · No Sign-In Required</p>
              <h1 className="text-2xl font-bold mt-1">Request Emergency Ambulance (SOS)</h1>
            </div>
            <a
              href="tel:112"
              className="inline-flex items-center gap-2 rounded-lg bg-[#E53935] px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
            >
              <PhoneCall className="w-4 h-4" />
              Nigeria Emergency: 112
            </a>
          </div>

          <div className="px-6 py-4 bg-[#F4F0FA]/70 border-b border-slate-200 grid grid-cols-3 gap-3">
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
                  <span className={`text-xs font-bold ${active ? 'text-[#24123B]' : 'text-slate-500'}`}>
                    {s.label}
                  </span>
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
                  <p className="text-xs mt-1">Never wait if connectivity is unstable — dial 112 directly for national emergency services.</p>
                </div>
              </div>
            )}

            {sosStep === 1 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-sm font-bold text-[#24123B] mb-3">What is the emergency?</h2>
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
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                              selected ? 'bg-[#7025C8] text-white' : 'bg-[#F4F0FA] text-[#7025C8]'
                            }`}
                          >
                            <Icon className="w-5 h-5" />
                          </div>
                          <span className="text-xs font-bold text-[#24123B]">{item.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-4">
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Or select detailed clinical category
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#7025C8]"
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
                    <button
                      type="button"
                      onClick={() => setPatientCount((c) => Math.max(1, c - 1))}
                      className="w-9 h-9 rounded-xl bg-white border border-slate-300 flex items-center justify-center text-[#24123B] hover:border-[#7025C8] cursor-pointer"
                      aria-label="Decrease patient count"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-lg font-extrabold text-[#24123B] tabular-nums w-8 text-center">
                      {patientCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPatientCount((c) => Math.min(50, c + 1))}
                      className="w-9 h-9 rounded-xl bg-white border border-slate-300 flex items-center justify-center text-[#24123B] hover:border-[#7025C8] cursor-pointer"
                      aria-label="Increase patient count"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => onNavigate('/')}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setSosStep(2)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#7025C8] px-6 py-3 text-sm font-bold text-white hover:bg-[#5c1da8] cursor-pointer"
                  >
                    Continue
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {sosStep === 2 && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-bold text-[#24123B]">
                      Street Address / Pickup Location *
                    </label>
                    <button
                      type="button"
                      onClick={detectGpsLocation}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#7025C8] hover:underline cursor-pointer"
                    >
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
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#7025C8]"
                  />
                  {gpsNotice && <p className="text-[11px] text-slate-600 mt-1">{gpsNotice}</p>}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nearest Landmark (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Opposite Zenith Bank, Lekki Gate"
                      value={landmark}
                      onChange={(e) => setLandmark(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#7025C8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Brief Emergency Description (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Consciousness level, bleeding, breathing..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#7025C8]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSosStep(1)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setSosStep(3)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#7025C8] px-6 py-3 text-sm font-bold text-white hover:bg-[#5c1da8] cursor-pointer"
                  >
                    Continue
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {sosStep === 3 && (
              <div className="space-y-5">
                <div className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <p className="text-slate-500">Emergency Category</p>
                    <p className="font-bold text-[#24123B] mt-0.5">{category} ({patientCount} patient{patientCount > 1 ? 's' : ''})</p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-slate-500">Pickup Location</p>
                    <p className="font-bold text-[#24123B] mt-0.5">
                      {addressText || 'Specify street address below'} {landmark ? `· ${landmark}` : ''}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Caller Phone Number *
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="+234 803 000 0000"
                      value={callerPhone}
                      onChange={(e) => setCallerPhone(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#7025C8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Caller or Patient Name (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Chinedu Okafor"
                      value={callerName}
                      onChange={(e) => setCallerName(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#7025C8]"
                    />
                  </div>
                </div>

                {!addressText && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Street Address / Pickup Location *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. 24 Admiralty Way, Lekki Phase 1, Lagos"
                      value={addressText}
                      onChange={(e) => setAddressText(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#7025C8]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Billing / Coverage Arrangement (Does Not Delay Dispatch)
                  </label>
                  <select
                    value={paymentCoverage}
                    onChange={(e) => setPaymentCoverage(e.target.value as 'POST_SERVICE' | 'CORPORATE' | 'SPONSORED')}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#7025C8]"
                  >
                    <option value="POST_SERVICE">Post-Service / Direct Billing</option>
                    <option value="CORPORATE">Corporate / Employer Retainer</option>
                    <option value="SPONSORED">Sponsored / Subsidy Request</option>
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Critical principle: Emergency dispatch is never blocked by registration or payment authorisation.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setSosStep(2)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={sosSubmitting}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#E53935] px-6 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer shadow-sm"
                  >
                    <AlertCircle className="w-4 h-4" />
                    {sosSubmitting ? 'Transmitting to Command Centre...' : 'Dispatch Emergency Request Now'}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      </section>
    );
  }

  if (activeSection === 'track') {
    const em = trackedData?.emergency ?? null;
    const amb = trackedData?.ambulance ?? null;
    const currentStepIdx = em ? WORKFLOW_STEPS.findIndex((s) => s.key === em.status) : -1;

    return (
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#24123B]">Authorised Live Ambulance Tracking</h1>
              <p className="text-sm text-slate-600 mt-0.5">
                Enter your emergency reference and tracking token (or sign in as the requesting patient) to monitor dispatch telemetry.
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadTrackedEmergency(trackRef, trackingToken);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={trackRef}
                onChange={(e) => setTrackRef(e.target.value)}
                placeholder="Reference (e.g. RA-89234)"
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-mono uppercase focus:outline-none focus:border-[#7025C8]"
              />
              <input
                type="text"
                value={trackingToken}
                onChange={(e) => setTrackingToken(e.target.value)}
                placeholder="Guest Tracking Token"
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-mono focus:outline-none focus:border-[#7025C8]"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#7025C8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#5c1da8] cursor-pointer whitespace-nowrap"
              >
                Track Unit
              </button>
            </form>
          </div>

          {sosSuccessRef && em?.referenceCode === sosSuccessRef && (
            <div className="mt-4 rounded-xl bg-[#168A50]/10 border border-[#168A50]/30 p-3.5 text-sm text-[#168A50] flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>
                <strong>Confirmed by Command Centre:</strong> Emergency <strong>{sosSuccessRef}</strong> is logged and active in the Lagos dispatch queue.
              </span>
            </div>
          )}
        </div>

        {trackLoading && (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-600">
            Verifying tracking authorization and loading live telemetry...
          </div>
        )}

        {trackError && (
          <div className="bg-white rounded-2xl border border-red-200 p-6 text-sm text-red-700 space-y-2">
            <p className="font-semibold">{trackError}</p>
            <p className="text-xs text-slate-600">
              For patient privacy and NDPA compliance, emergency records cannot be queried without a valid tracking token or signed-in owner account.
            </p>
          </div>
        )}

        {em && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <span className="text-xs font-mono font-bold text-[#7025C8]">{em.referenceCode}</span>
                    <h2 className="text-lg font-bold text-[#24123B]">{em.category} · {em.priority} Priority</h2>
                  </div>
                  <span className="text-xs font-semibold px-3 py-1 rounded-lg bg-[#F4F0FA] text-[#7025C8]">
                    {em.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <LiveTrackingMap emergency={em} ambulance={amb} hospital={trackedData?.hospital ?? null} />

                {amb ? (
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-slate-100 pt-4">
                    <div>
                      <p className="text-slate-500">Ambulance Unit</p>
                      <p className="font-bold text-[#24123B] mt-0.5">{amb.unitCode} ({amb.category})</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Operator</p>
                      <p className="font-semibold text-[#24123B] mt-0.5">{amb.providerName || 'RapidAmbulance Fleet'}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Estimated Arrival</p>
                      <p className="font-bold text-[#7025C8] tabular-nums mt-0.5">
                        {em.etaMinutes ? `${em.etaMinutes} min` : 'Calculating route'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">GPS Telemetry</p>
                      <p className={`font-semibold tabular-nums mt-0.5 ${gpsAgeMinutes !== null && gpsAgeMinutes > 5 ? 'text-[#F0A51B]' : 'text-[#168A50]'}`}>
                        {gpsAgeMinutes !== null
                          ? gpsAgeMinutes > 5
                            ? `Stale (${gpsAgeMinutes}m ago)`
                            : 'Live Verified'
                          : 'Awaiting GPS Ping'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl bg-[#F4F0FA] p-4 text-xs text-[#24123B]">
                    Dispatcher <strong>{em.assignedDispatcherName}</strong> is matching the closest verified ambulance. Live vehicle location will appear immediately after crew acceptance.
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="text-sm font-bold text-[#24123B] mb-4">Emergency Request Status Workflow</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {WORKFLOW_STEPS.slice(0, 8).map((step, idx) => {
                    const completed = currentStepIdx >= idx;
                    return (
                      <div
                        key={step.key}
                        className={`rounded-xl p-2.5 border text-xs ${
                          completed
                            ? 'bg-[#7025C8] text-white border-[#7025C8]'
                            : 'bg-slate-50 text-slate-500 border-slate-200'
                        }`}
                      >
                        <p className="font-mono text-[10px] opacity-80">0{idx + 1}</p>
                        <p className="font-semibold mt-0.5">{step.label}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#24123B]">Incident & Crew Details</h3>
                <div className="text-xs space-y-2 text-slate-700">
                  <p><span className="text-slate-500">Location:</span> {em.addressText}</p>
                  {em.landmark && <p><span className="text-slate-500">Landmark:</span> {em.landmark}</p>}
                  <p><span className="text-slate-500">Dispatcher:</span> {em.assignedDispatcherName}</p>
                  <p><span className="text-slate-500">Destination Hospital:</span> {trackedData?.hospital?.name || 'Pending triage selection'}</p>
                  {trackedData?.crew && trackedData.crew.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <p className="font-semibold text-[#24123B] mb-1">Assigned Medical Crew</p>
                      {trackedData.crew.map((c) => (
                        <p key={c.id} className="text-slate-600">
                          {c.fullName} · {c.roleType} ({c.rating}★)
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="text-sm font-bold text-[#24123B] mb-3">Verified Incident Audit Trail</h3>
                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {trackedData?.events.map((ev) => (
                    <div key={ev.id} className="text-xs border-b border-slate-100 pb-2.5 last:border-0">
                      <p className="font-semibold text-[#24123B]">{ev.eventType.replace(/_/g, ' ')}</p>
                      <p className="text-slate-600 mt-0.5">{ev.notes}</p>
                      <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        {ev.actorName} · {new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }

  if (activeSection === 'hospitals') {
    return (
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#24123B]">Participating Hospitals & Bed Capacity</h1>
            <p className="text-sm text-slate-600 mt-1">
              Public receiving status across verified healthcare facilities. Unconfirmed capacities are explicitly labelled.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={hospSearch}
                onChange={(e) => {
                  setHospSearch(e.target.value);
                  loadHospitals(e.target.value);
                }}
                placeholder="Search Lagos hospitals..."
                className="pl-9 pr-4 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#7025C8]"
              />
            </div>
          </div>
        </div>

        {hospLoading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Loading hospital directory...
          </div>
        ) : hospitals.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            No hospitals found matching your query.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {hospitals.map((h) => (
              <div key={h.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-base font-bold text-[#24123B]">{h.name}</h2>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-md whitespace-nowrap ${
                        h.receivingStatus === 'RECEIVING'
                          ? 'bg-[#168A50]/10 text-[#168A50]'
                          : h.receivingStatus === 'LIMITED'
                            ? 'bg-[#F0A51B]/15 text-[#9c6603]'
                            : 'bg-red-50 text-[#E53935]'
                      }`}
                    >
                      {h.receivingStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#7025C8] shrink-0" />
                    {h.address}
                  </p>
                  <p className="text-xs text-slate-500 mt-2">
                    {(h.servicesJson || []).join(' · ')}
                  </p>

                  <div className="grid grid-cols-2 gap-2.5 mt-4 text-xs">
                    <div className="rounded-xl bg-[#F4F0FA] p-2.5">
                      <p className="text-slate-600">ICU Beds</p>
                      <p className="text-base font-bold text-[#24123B] tabular-nums">{h.icuBedsAvailable}</p>
                      <p className="text-[10px] text-slate-500">{h.icuStatus.replace(/_/g, ' ')}</p>
                    </div>
                    <div className="rounded-xl bg-[#F4F0FA] p-2.5">
                      <p className="text-slate-600">General ER Beds</p>
                      <p className="text-base font-bold text-[#24123B] tabular-nums">{h.generalBedsAvailable}</p>
                      <p className="text-[10px] text-slate-500">{h.generalStatus.replace(/_/g, ' ')}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5">
                      <p className="text-slate-600">Maternity</p>
                      <p className="text-sm font-bold text-[#24123B] tabular-nums">{h.maternityBedsAvailable} beds</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5">
                      <p className="text-slate-600">Neonatal</p>
                      <p className="text-sm font-bold text-[#24123B] tabular-nums">{h.neonatalBedsAvailable} beds</p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>Updated: {new Date(h.capacityUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="font-semibold text-[#7025C8]">{h.emergencyContact}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  // Homepage / Services (Public Website Only — Strictly Zero Internal Admin/Ops Exposure!)
  return (
    <div className="space-y-12 pb-16">
      <section className="bg-gradient-to-br from-[#24123B] via-[#4C1A8C] to-[#7025C8] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
            <p className="text-xs font-semibold tracking-wide text-[#F4F0FA]/80">
              Nigeria Emergency Medical Coordination · Every Second Matters
            </p>
            <h1 className="text-3xl sm:text-5xl font-extrabold leading-tight [text-wrap:balance]">
              Emergency Medical Logistics for Nigerians
            </h1>
            <p className="text-base text-[#F4F0FA]/90 leading-relaxed max-w-xl">
              Fast ambulance dispatch, live hospital bed coordination, and verified blood & oxygen logistics — accessible immediately without registration or payment barriers.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSosStep(1);
                  onNavigate('/emergency/request');
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E53935] px-6 py-3.5 text-sm font-bold text-white hover:bg-red-700 shadow-lg cursor-pointer whitespace-nowrap"
              >
                <AlertCircle className="w-4 h-4" />
                Request Ambulance (SOS)
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/track')}
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 border border-white/25 px-5 py-3.5 text-sm font-semibold text-white hover:bg-white/20 cursor-pointer whitespace-nowrap"
              >
                <MapPin className="w-4 h-4" />
                Track Ambulance
              </button>
            </div>
            <p className="text-xs text-[#F4F0FA]/75 pt-1">
              Coordinating alongside Nigeria’s national 112 emergency number. RapidAmbulance does not replace 112 public emergency services.
            </p>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[280px] rounded-2xl overflow-hidden border border-white/15 bg-[#24123B] shadow-2xl relative">
              <img
                src="/src/assets/images/hero_lagos_ambulance_1797285790479.jpg"
                alt="RapidAmbulance emergency response vehicle in Lagos, Nigeria"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#24123B]/80 via-transparent to-transparent flex items-end p-5">
                <div className="text-xs text-white/95">
                  <p className="font-bold text-sm">Lagos Pilot Dispatch Corridor Active</p>
                  <p className="text-white/80 mt-0.5">Company-Owned ALS/BLS Fleet · Verified Partner Operators · Live Hospital Bed Sync</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Public Quick Actions */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 -mt-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {[
            { label: 'Book Ambulance', sub: 'Immediate SOS', icon: Truck, action: () => { setSosStep(1); onNavigate('/emergency/request'); } },
            { label: 'Track Ambulance', sub: 'Authorised Route', icon: MapPin, action: () => onNavigate('/track') },
            { label: 'Find Hospitals', sub: 'Public ER Directory', icon: Building2, action: () => onNavigate('/find-hospitals') },
            { label: 'Patient Sign In', sub: 'Medical Profile & Trips', icon: HeartPulse, action: () => onNavigate('/login') },
            { label: 'Medical Logistics', sub: 'Blood & Oxygen Onboarding', icon: Package, action: () => onNavigate('/register') },
            { label: 'Partner Onboarding', sub: 'Providers, Hospitals & Corp', icon: UserPlus, action: () => onNavigate('/register') },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.label}
                type="button"
                onClick={card.action}
                className="bg-white rounded-2xl border border-slate-200 p-4 text-left hover:border-[#7025C8] transition-colors shadow-sm cursor-pointer group"
              >
                <div className="w-10 h-10 rounded-xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center mb-3 group-hover:bg-[#7025C8] group-hover:text-white transition-colors">
                  <Icon className="w-5 h-5" />
                </div>
                <p className="text-sm font-bold text-[#24123B]">{card.label}</p>
                <p className="text-xs text-slate-500 mt-0.5">{card.sub}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Public Service Highlights */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
            <img
              src="/src/assets/images/dispatch_command_center_1797285794686.jpg"
              alt="RapidAmbulance Emergency Dispatch Coordination"
              referrerPolicy="no-referrer"
              className="h-44 w-full object-cover"
            />
            <div className="p-5 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-base font-bold text-[#24123B]">01. Rapid Emergency Triage & Dispatch</h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  Verified dispatchers coordinate company-owned and partner ambulances with live ETA tracking and zero payment barriers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/emergency/request')}
                className="mt-4 text-xs font-bold text-[#7025C8] hover:underline text-left cursor-pointer"
              >
                Request Emergency SOS →
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
            <img
              src="/src/assets/images/hospital_emergency_bay_1797285793783.jpg"
              alt="Nigerian hospital emergency trauma receiving bay"
              referrerPolicy="no-referrer"
              className="h-44 w-full object-cover"
            />
            <div className="p-5 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-base font-bold text-[#24123B]">02. Verified Hospital Directory</h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  Check public emergency receiving status across verified partner hospitals before transport begins.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/find-hospitals')}
                className="mt-4 text-xs font-bold text-[#7025C8] hover:underline text-left cursor-pointer"
              >
                Browse Participating Hospitals →
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
            <img
              src="/src/assets/images/medical_logistics_coldchain_1797285792913.jpg"
              alt="Blood bank and medical oxygen logistics facility"
              referrerPolicy="no-referrer"
              className="h-44 w-full object-cover"
            />
            <div className="p-5 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-base font-bold text-[#24123B]">03. Partner, Facility & Corporate Onboarding</h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  Ambulance operators, hospitals, blood banks, oxygen suppliers, and employers apply under strict compliance verification.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="mt-4 text-xs font-bold text-[#7025C8] hover:underline text-left cursor-pointer"
              >
                Apply for Organisation Account →
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ & Trust Compliance */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#7025C8]">
            <ShieldCheck className="w-5 h-5" />
            <h3 className="text-base font-bold text-[#24123B]">Trust, Safety & Role Isolation</h3>
          </div>
          <ul className="text-xs text-slate-600 space-y-2.5 leading-relaxed">
            <li>• Strict role-based access control enforces separate portals and multi-tenant data isolation across providers, hospitals, and corporate clients.</li>
            <li>• Sensitive patient medical profiles are isolated and governed under Nigeria Data Protection Act (NDPA) 2023 consent controls.</li>
            <li>• Emergency SOS requests never require registration or upfront payment authorisation.</li>
            <li>• RapidAmbulance coordinates with Nigeria’s 112 service and state emergency agencies such as LASAMBUS.</li>
          </ul>
        </div>

        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6">
          <h3 className="text-base font-bold text-[#24123B] mb-3 flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[#7025C8]" />
            Frequently Asked Questions
          </h3>
          <div className="divide-y divide-slate-100">
            {[
              {
                q: 'Can I request an ambulance without creating an account or paying upfront?',
                a: 'Yes. Guest SOS requests go directly to the Emergency Dispatch Command Centre and issue you a private tracking token immediately.',
              },
              {
                q: 'How do partners, hospitals, and corporate organisations get portal access?',
                a: 'Register via the onboarding flow to submit verification documents. Accounts remain in Pending Verification until reviewed and activated by Platform Administration.',
              },
              {
                q: 'Can anyone view another patient’s emergency details or a provider’s earnings?',
                a: 'No. Every portal route, API endpoint, database query, and real-time room enforces strict role and organisation ownership checks.',
              },
            ].map((item, idx) => (
              <div key={idx} className="py-3">
                <button
                  type="button"
                  onClick={() => setFaqOpen(faqOpen === idx ? null : idx)}
                  className="w-full flex items-center justify-between text-left text-sm font-semibold text-[#24123B] cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${faqOpen === idx ? 'rotate-180' : ''}`} />
                </button>
                {faqOpen === idx && <p className="text-xs text-slate-600 mt-2 leading-relaxed">{item.a}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
