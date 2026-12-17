import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  HeartPulse,
  MapPin,
  MessageSquare,
  PhoneCall,
  Radio,
  Send,
  ShieldAlert,
  Sparkles,
  Truck,
  UserCheck,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type {
  AmbulanceMatchCandidate,
  AmbulanceRecord,
  EmergencyCommunicationRecord,
  EmergencyRequest,
  ExcludedAmbulanceReason,
  FirstResponderRecord,
  HospitalRecord,
  HospitalReferralRecord,
  IncidentEventRecord,
} from '../../types/rapid.ts';

interface DispatchContextualPanelProps {
  selectedEmergency: EmergencyRequest | null;
  selectedAmbulance: AmbulanceRecord | null;
  selectedHospital: HospitalRecord | null;
  hospitals: HospitalRecord[];
  firstResponders: FirstResponderRecord[];
  canAssign: boolean;
  canEscalate: boolean;
  onRefresh: () => Promise<void>;
  onActionFeedback: (msg: string) => void;
  onDraftDirtyChange?: (dirty: boolean) => void;
}

type ContextTab = 'match' | 'triage' | 'hospital' | 'comms' | 'copilot';

export const DispatchContextualPanel: React.FC<DispatchContextualPanelProps> = ({
  selectedEmergency,
  selectedAmbulance,
  selectedHospital,
  hospitals,
  firstResponders,
  canAssign,
  canEscalate,
  onRefresh,
  onActionFeedback,
  onDraftDirtyChange,
}) => {
  const [contextMode, setContextMode] = useState<'emergency' | 'ambulance' | 'hospital'>('emergency');
  const [subTab, setSubTab] = useState<ContextTab>('match');

  // Assignment & weight controls
  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [etaWeight, setEtaWeight] = useState(40);
  const [clinicalWeight, setClinicalWeight] = useState(25);
  const [customRecs, setCustomRecs] = useState<AmbulanceMatchCandidate[] | null>(null);
  const [customExcluded, setCustomExcluded] = useState<ExcludedAmbulanceReason[] | null>(null);
  const [showWeights, setShowWeights] = useState(false);

  // Triage form
  const [consciousness, setConsciousness] = useState('ALERT');
  const [breathingStatus, setBreathingStatus] = useState('NORMAL');
  const [severeBleeding, setSevereBleeding] = useState(false);
  const [seriousInjury, setSeriousInjury] = useState(false);
  const [maternityStatus, setMaternityStatus] = useState(false);
  const [ageGroup, setAgeGroup] = useState('ADULT');
  const [reportedSymptoms, setReportedSymptoms] = useState('');
  const [knownMedicalInfo, setKnownMedicalInfo] = useState('');
  const [confirmedPriority, setConfirmedPriority] = useState('HIGH');
  const [priorityChangeReason, setPriorityChangeReason] = useState('');

  // Timeline, comms & GPS trail
  const [timeline, setTimeline] = useState<IncidentEventRecord[]>([]);
  const [referrals, setReferrals] = useState<HospitalReferralRecord[]>([]);
  const [messages, setMessages] = useState<EmergencyCommunicationRecord[]>([]);
  const [gatewayCaps, setGatewayCaps] = useState<Record<string, boolean>>({});
  const [msgChannel, setMsgChannel] = useState<'IN_APP' | 'SMS' | 'PUSH' | 'WHATSAPP' | 'CALL'>('IN_APP');
  const [msgRecipientType, setMsgRecipientType] = useState<'CALLER' | 'AMBULANCE_CREW' | 'HOSPITAL' | 'FIRST_RESPONDER' | 'SUPERVISOR'>('AMBULANCE_CREW');
  const [msgBody, setMsgBody] = useState('');

  // GPS trail for selected ambulance
  const [gpsTrail, setGpsTrail] = useState<Array<{ id: string; lat: number; lng: number; speedKmh: number; recordedAt: string }>>([]);

  // AI Copilot
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [copilotBrief, setCopilotBrief] = useState<{
    operationalSummary: string;
    suggestedQuestionsForCaller: string[];
    ambulanceSuitabilityNote: string;
    hospitalSuitabilityNote: string;
    escalationConsideration: string;
    handoverBriefDraft: string;
  } | null>(null);

  useEffect(() => {
    if (selectedEmergency) setContextMode('emergency');
  }, [selectedEmergency?.id]);

  useEffect(() => {
    if (selectedAmbulance && !selectedEmergency) setContextMode('ambulance');
  }, [selectedAmbulance, selectedEmergency]);

  useEffect(() => {
    const hasHospitalChange = Boolean(
      selectedEmergency &&
        selectedHospitalId &&
        selectedHospitalId !== (selectedEmergency.targetHospitalId || ''),
    );
    onDraftDirtyChange?.(overrideReason.trim().length > 0 || hasHospitalChange || msgBody.trim().length > 0);
  }, [overrideReason, selectedHospitalId, selectedEmergency, msgBody, onDraftDirtyChange]);

  useEffect(() => {
    if (!selectedEmergency) return;
    setCustomRecs(null);
    setCustomExcluded(null);
    setCopilotBrief(null);
    setCopilotError(null);
    setConfirmedPriority(selectedEmergency.priority);
    setPriorityChangeReason('');
    setSelectedHospitalId(selectedEmergency.targetHospitalId || '');

    const t = selectedEmergency.triage;
    setConsciousness(t?.consciousness || 'ALERT');
    setBreathingStatus(t?.breathingStatus || 'NORMAL');
    setSevereBleeding(Boolean(t?.severeBleeding));
    setSeriousInjury(Boolean(t?.seriousInjury));
    setMaternityStatus(Boolean(t?.maternityStatus));
    setAgeGroup(t?.ageGroup || 'ADULT');
    setReportedSymptoms(t?.reportedSymptoms || selectedEmergency.description || '');
    setKnownMedicalInfo(t?.knownMedicalInfo || '');

    let cancelled = false;
    Promise.all([
      authFetch(`/api/v1/dispatch/${selectedEmergency.id}/timeline`).then((r) => r.json()),
      authFetch(`/api/v1/dispatch/${selectedEmergency.id}/messages`).then((r) => r.json()),
    ])
      .then(([tlData, msgData]) => {
        if (cancelled) return;
        setTimeline(tlData.events ?? []);
        setReferrals(tlData.referrals ?? []);
        setMessages(msgData.messages ?? []);
        setGatewayCaps(msgData.gatewayCapabilities ?? {});
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [selectedEmergency]);

  useEffect(() => {
    if (!selectedAmbulance) return;
    let cancelled = false;
    authFetch(`/api/v1/dispatch/ambulances/${selectedAmbulance.id}/location`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setGpsTrail(data.trail ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedAmbulance]);

  const activeRecs = customRecs ?? selectedEmergency?.recommendations ?? [];
  const activeExcluded = customExcluded ?? selectedEmergency?.excludedUnits ?? [];

  const handleRecalculateWeights = async () => {
    if (!selectedEmergency) return;
    const res = await authFetch(
      `/api/v1/dispatch/recommendations/${selectedEmergency.id}?etaWeight=${etaWeight}&clinicalWeight=${clinicalWeight}`,
    );
    const data = await res.json();
    if (res.ok) {
      setCustomRecs(data.recommendations ?? []);
      setCustomExcluded(data.excludedUnits ?? []);
    }
  };

  const handleAssign = async (ambulanceId: string, matchScore: number, isOverride: boolean) => {
    if (!selectedEmergency || !canAssign) return;
    const isReassign = Boolean(selectedEmergency.assignedAmbulanceId && selectedEmergency.assignedAmbulanceId !== ambulanceId);
    const endpoint = isReassign
      ? `/api/v1/dispatch/${selectedEmergency.id}/reassign`
      : `/api/v1/dispatch/${selectedEmergency.id}/assign`;
    const res = await authFetch(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        ambulanceId,
        hospitalId: selectedHospitalId || selectedEmergency.targetHospitalId || null,
        overrideReason: isOverride ? overrideReason || 'Dispatcher clinical judgement override' : '',
        matchScore,
        idempotencyKey: `${selectedEmergency.id}-${ambulanceId}-${Date.now()}`,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onActionFeedback(
        `${isReassign ? 'Reassigned' : 'Assigned'} unit to ${selectedEmergency.referenceCode}. 90s crew acknowledgement window started.`,
      );
      setOverrideReason('');
      await onRefresh();
    } else {
      onActionFeedback(data.error || 'Assignment conflict or failure.');
    }
  };

  const handleAcknowledge = async () => {
    if (!selectedEmergency || !canAssign) return;
    const res = await authFetch(`/api/v1/dispatch/${selectedEmergency.id}/acknowledge`, { method: 'POST' });
    if (res.ok) {
      onActionFeedback(`Acknowledged ${selectedEmergency.referenceCode}.`);
      await onRefresh();
    }
  };

  const handleTimeoutAssignment = async () => {
    if (!selectedEmergency?.pendingAssignment) return;
    const res = await authFetch(
      `/api/v1/dispatch/assignments/${selectedEmergency.pendingAssignment.id}/timeout`,
      { method: 'POST' },
    );
    const data = await res.json();
    if (res.ok) {
      onActionFeedback(`Timed out pending assignment for ${selectedEmergency.referenceCode} and returned unit to pool.`);
      await onRefresh();
    } else {
      onActionFeedback(data.error || 'Could not process timeout');
    }
  };

  const handleEscalate = async () => {
    if (!selectedEmergency || !canEscalate) return;
    const res = await authFetch(`/api/v1/dispatch/${selectedEmergency.id}/escalate`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Escalated by Dispatch Supervisor from Command Workspace' }),
    });
    const data = await res.json();
    if (res.ok) {
      onActionFeedback(`Escalated ${selectedEmergency.referenceCode} to CRITICAL.`);
      await onRefresh();
    } else {
      onActionFeedback(data.error || 'Escalation failed');
    }
  };

  const handleSaveTriage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmergency || !canAssign) return;
    const res = await authFetch(`/api/v1/dispatch/${selectedEmergency.id}/triage`, {
      method: 'PUT',
      body: JSON.stringify({
        reportedSymptoms,
        consciousness,
        breathingStatus,
        severeBleeding,
        seriousInjury,
        maternityStatus,
        ageGroup,
        knownMedicalInfo,
        confirmedPriority,
        priorityChangeReason,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onActionFeedback(`Saved triage assessment for ${selectedEmergency.referenceCode}.`);
      setPriorityChangeReason('');
      await onRefresh();
    } else {
      onActionFeedback(data.error || 'Failed to save triage');
    }
  };

  const handleCreateReferral = async (hospId: string) => {
    if (!selectedEmergency || !canAssign) return;
    const res = await authFetch(`/api/v1/dispatch/${selectedEmergency.id}/referrals`, {
      method: 'POST',
      body: JSON.stringify({
        hospitalId: hospId,
        clinicalNotes: `${selectedEmergency.category} (${selectedEmergency.priority}) · ${reportedSymptoms || selectedEmergency.description || 'Incoming emergency'}`,
        expectedEtaMinutes: selectedEmergency.etaMinutes ?? 18,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onActionFeedback(`Pre-arrival referral sent to ${data.hospital?.name || 'selected hospital'}.`);
      await onRefresh();
    } else {
      onActionFeedback(data.error || 'Failed to create referral');
    }
  };

  const handleDispatchResponder = async (responderId: string) => {
    if (!selectedEmergency || !canAssign) return;
    const res = await authFetch(`/api/v1/dispatch/${selectedEmergency.id}/responders`, {
      method: 'POST',
      body: JSON.stringify({ responderId }),
    });
    const data = await res.json();
    if (res.ok) {
      onActionFeedback(`Dispatched first responder ${data.responder?.fullName || ''}.`);
      await onRefresh();
    } else {
      onActionFeedback(data.error || 'Failed to dispatch responder');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmergency || !msgBody.trim()) return;
    const recipientName =
      msgRecipientType === 'CALLER'
        ? selectedEmergency.callerName
        : msgRecipientType === 'HOSPITAL'
          ? hospitals.find((h) => h.id === (selectedHospitalId || selectedEmergency.targetHospitalId))?.name || 'Receiving ER'
          : msgRecipientType === 'AMBULANCE_CREW'
            ? 'Assigned Ambulance Crew'
            : msgRecipientType;
    const recipientContact = msgRecipientType === 'CALLER' ? selectedEmergency.callerPhone : '';

    const res = await authFetch(`/api/v1/dispatch/${selectedEmergency.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        channel: msgChannel,
        recipientType: msgRecipientType,
        recipientName,
        recipientContact,
        messageBody: msgBody,
      }),
    });
    const data = await res.json();
    if (res.ok && data.message) {
      setMessages((prev) => [data.message, ...prev]);
      setMsgBody('');
      onActionFeedback(`Logged ${msgChannel} update (${data.message.deliveryStatus}).`);
    } else {
      onActionFeedback(data.error || 'Failed to send message');
    }
  };

  const handleRunCopilot = async () => {
    if (!selectedEmergency) return;
    setCopilotLoading(true);
    setCopilotError(null);
    try {
      const res = await authFetch('/api/v1/dispatch/copilot', {
        method: 'POST',
        body: JSON.stringify({ emergencyId: selectedEmergency.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCopilotError(data.error || 'AI Copilot unavailable.');
      } else {
        setCopilotBrief(data.briefing);
      }
    } catch {
      setCopilotError('Network error contacting AI Dispatch Copilot.');
    } finally {
      setCopilotLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
      {/* Entity Context Switcher */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setContextMode('emergency')}
            className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
              contextMode === 'emergency' ? 'bg-[#7025C8] text-white' : 'text-slate-600 hover:bg-slate-200/60'
            }`}
          >
            Incident
          </button>
          {selectedAmbulance && (
            <button
              type="button"
              onClick={() => setContextMode('ambulance')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                contextMode === 'ambulance' ? 'bg-[#7025C8] text-white' : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              Unit {selectedAmbulance.unitCode}
            </button>
          )}
          {selectedHospital && (
            <button
              type="button"
              onClick={() => setContextMode('hospital')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                contextMode === 'hospital' ? 'bg-[#7025C8] text-white' : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              Hospital
            </button>
          )}
        </div>
        {selectedEmergency && contextMode === 'emergency' && (
          <span className="font-mono font-bold text-[#24123B]">{selectedEmergency.referenceCode}</span>
        )}
      </div>

      {/* Ambulance Context View */}
      {contextMode === 'ambulance' && selectedAmbulance && (
        <div className="p-4 space-y-4 text-xs">
          <div className="flex items-start justify-between border-b border-slate-100 pb-3">
            <div>
              <p className="font-bold text-sm text-[#24123B]">
                {selectedAmbulance.unitCode} · {selectedAmbulance.category}
              </p>
              <p className="text-slate-600">
                {selectedAmbulance.makeModel} ({selectedAmbulance.registrationNumber})
              </p>
              <p className="text-slate-500 mt-0.5">
                {selectedAmbulance.providerName} · {selectedAmbulance.baseLocation}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#F4F0FA] font-bold text-[#7025C8]">
              {selectedAmbulance.status.replace(/_/g, ' ')}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            <div className="rounded-xl border border-slate-200 p-2.5">
              <p className="text-slate-500">Telemetry Age</p>
              <p className={`font-bold mt-0.5 ${selectedAmbulance.isGpsStale ? 'text-[#E53935]' : 'text-[#168A50]'}`}>
                {selectedAmbulance.isGpsStale
                  ? `Stale (${selectedAmbulance.gpsAgeMinutes ?? '?'}m old)`
                  : `Live (${selectedAmbulance.gpsAgeMinutes ?? 0}m ago)`}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-2.5">
              <p className="text-slate-500">Fuel & Checklist</p>
              <p className="font-bold text-[#24123B] mt-0.5">
                {selectedAmbulance.fuelLevelPct}% · {selectedAmbulance.equipmentChecklistOk !== false ? 'Ready' : 'Incomplete'}
              </p>
            </div>
          </div>

          {selectedAmbulance.readinessAlerts && selectedAmbulance.readinessAlerts.length > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900 space-y-1">
              <p className="font-bold">Readiness & Compliance Alerts</p>
              {selectedAmbulance.readinessAlerts.map((al) => (
                <p key={al}>· {al}</p>
              ))}
            </div>
          )}

          <div>
            <p className="font-bold text-[#24123B] mb-1.5">Assigned Crew & Certifications</p>
            {(selectedAmbulance.crewMembers ?? []).length === 0 ? (
              <p className="text-slate-500">No crew linked to this vehicle record.</p>
            ) : (
              <div className="space-y-1.5">
                {selectedAmbulance.crewMembers!.map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-200 p-2 flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-[#24123B]">{c.fullName} · {c.roleType}</p>
                      <p className="text-slate-500">{c.qualificationSummary} · Cert exp {c.certificationExpiresAt}</p>
                    </div>
                    <span className="font-mono text-[11px] text-[#7025C8]">{c.dutyStatus}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="font-bold text-[#24123B] mb-1.5">Recent GPS Breadcrumb Trail</p>
            {gpsTrail.length === 0 ? (
              <p className="text-slate-500">No historical GPS breadcrumbs recorded yet.</p>
            ) : (
              <div className="space-y-1 max-h-40 overflow-y-auto tabular-nums font-mono text-[11px]">
                {gpsTrail.slice(0, 8).map((pt) => (
                  <div key={pt.id} className="flex justify-between text-slate-600 border-b border-slate-100 py-1">
                    <span>{pt.lat.toFixed(4)}, {pt.lng.toFixed(4)} ({pt.speedKmh} km/h)</span>
                    <span>{new Date(pt.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Hospital Context View */}
      {contextMode === 'hospital' && selectedHospital && (
        <div className="p-4 space-y-3 text-xs">
          <div className="border-b border-slate-100 pb-3">
            <p className="text-sm font-bold text-[#24123B]">{selectedHospital.name}</p>
            <p className="text-slate-600 mt-0.5">{selectedHospital.address}</p>
            <p className="text-slate-500 mt-1">
              Receiving: <strong className="text-[#168A50]">{selectedHospital.receivingStatus}</strong> · Emergency: {selectedHospital.emergencyContact}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-xl border border-slate-200 p-2.5">
              <p className="text-slate-500">ICU Beds</p>
              <p className="font-bold text-[#24123B]">{selectedHospital.icuBedsAvailable} ({selectedHospital.icuStatus.replace(/_/g, ' ')})</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-2.5">
              <p className="text-slate-500">General ER</p>
              <p className="font-bold text-[#24123B]">{selectedHospital.generalBedsAvailable} ({selectedHospital.generalStatus.replace(/_/g, ' ')})</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-2.5">
              <p className="text-slate-500">Maternity</p>
              <p className="font-bold text-[#24123B]">{selectedHospital.maternityBedsAvailable} ({selectedHospital.maternityStatus.replace(/_/g, ' ')})</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-2.5">
              <p className="text-slate-500">Neonatal</p>
              <p className="font-bold text-[#24123B]">{selectedHospital.neonatalBedsAvailable} ({selectedHospital.neonatalStatus.replace(/_/g, ' ')})</p>
            </div>
          </div>
          {selectedEmergency && canAssign && selectedEmergency.assignedAmbulanceId && (
            <button
              type="button"
              onClick={() => handleCreateReferral(selectedHospital.id)}
              className="w-full rounded-xl bg-[#7025C8] text-white font-semibold py-2 cursor-pointer hover:bg-[#5c1da8]"
            >
              Send Referral for {selectedEmergency.referenceCode}
            </button>
          )}
        </div>
      )}

      {/* Selected Emergency Workspace */}
      {contextMode === 'emergency' && !selectedEmergency && (
        <div className="p-8 text-center text-xs text-slate-500">
          Select an emergency from the central queue or map to inspect triage, ranked matches, hospital referrals, and comms.
        </div>
      )}

      {contextMode === 'emergency' && selectedEmergency && (
        <>
          {/* Incident Summary Header */}
          <div className="p-4 border-b border-slate-100 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-mono font-bold text-[#E53935]">
                  {selectedEmergency.referenceCode} · {selectedEmergency.priority} · {selectedEmergency.status.replace(/_/g, ' ')}
                </p>
                <h3 className="text-sm font-bold text-[#24123B] mt-0.5">
                  {selectedEmergency.category} ({selectedEmergency.patientCount} patient{selectedEmergency.patientCount > 1 ? 's' : ''})
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                {canAssign && !selectedEmergency.acknowledgedAt && (
                  <button
                    type="button"
                    onClick={handleAcknowledge}
                    className="rounded-lg bg-[#168A50] text-white px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  >
                    Acknowledge
                  </button>
                )}
                {canEscalate && selectedEmergency.status !== 'ESCALATED' && (
                  <button
                    type="button"
                    onClick={handleEscalate}
                    className="rounded-lg bg-[#E53935]/10 text-[#E53935] px-2.5 py-1 text-[11px] font-bold hover:bg-[#E53935]/20 cursor-pointer"
                  >
                    Escalate
                  </button>
                )}
              </div>
            </div>

            <p className="text-xs text-slate-600 flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#7025C8] shrink-0 mt-0.5" />
              <span>
                {selectedEmergency.addressText}
                {selectedEmergency.landmark ? ` (${selectedEmergency.landmark})` : ''}
              </span>
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-1">
              <span className="flex items-center gap-1.5">
                <a
                  href={`tel:${selectedEmergency.callerPhone}`}
                  className="inline-flex items-center gap-1 font-semibold text-[#7025C8] hover:underline"
                >
                  <PhoneCall className="w-3 h-3" />
                  {selectedEmergency.callerName} ({selectedEmergency.callerPhone})
                </a>
              </span>
              <span className="font-semibold text-slate-700">
                Coverage: {selectedEmergency.paymentCoverage.replace(/_/g, ' ')} (Dispatch never blocked)
              </span>
            </div>

            {selectedEmergency.pendingAssignment && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 flex items-center justify-between text-[11px] text-amber-900">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Clock className="w-3.5 h-3.5" />
                  Awaiting crew confirmation (Attempt #{selectedEmergency.pendingAssignment.attemptNumber})
                </span>
                {canAssign && (
                  <button
                    type="button"
                    onClick={handleTimeoutAssignment}
                    className="underline font-bold cursor-pointer"
                  >
                    Trigger Timeout
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Sub-Tab Selector */}
          <div className="grid grid-cols-5 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold">
            {(
              [
                { id: 'match', label: 'Dispatch', icon: Truck },
                { id: 'triage', label: 'Triage', icon: HeartPulse },
                { id: 'hospital', label: 'Hospitals', icon: Building2 },
                { id: 'comms', label: 'Comms', icon: MessageSquare },
                { id: 'copilot', label: 'Copilot', icon: Sparkles },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`py-2.5 flex flex-col items-center gap-0.5 cursor-pointer border-b-2 transition-colors ${
                    subTab === t.id
                      ? 'border-[#7025C8] text-[#7025C8] bg-white'
                      : 'border-transparent text-slate-500 hover:text-[#24123B]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Sub-Tab Content */}
          <div className="p-4 space-y-4 text-xs max-h-[540px] overflow-y-auto">
            {subTab === 'match' && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-[#24123B]">Intelligent Matching (Top 3 Candidates)</p>
                    <button
                      type="button"
                      onClick={() => setShowWeights((v) => !v)}
                      className="text-[11px] font-semibold text-[#7025C8] hover:underline cursor-pointer"
                    >
                      {showWeights ? 'Hide Weights' : 'Adjust Weights'}
                    </button>
                  </div>

                  {showWeights && (
                    <div className="rounded-xl bg-[#F4F0FA] p-3 space-y-2 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span>ETA Weight ({etaWeight}%)</span>
                        <input type="range" min={10} max={70} value={etaWeight} onChange={(e) => setEtaWeight(Number(e.target.value))} className="accent-[#7025C8]" />
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Clinical Fit Weight ({clinicalWeight}%)</span>
                        <input type="range" min={10} max={60} value={clinicalWeight} onChange={(e) => setClinicalWeight(Number(e.target.value))} className="accent-[#7025C8]" />
                      </div>
                      <button
                        type="button"
                        onClick={handleRecalculateWeights}
                        className="rounded-lg bg-[#7025C8] text-white px-3 py-1 font-semibold cursor-pointer"
                      >
                        Re-rank Candidates
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2">
                    <select
                      value={selectedHospitalId}
                      onChange={(e) => setSelectedHospitalId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                      aria-label="Destination hospital referral"
                    >
                      <option value="">Target hospital (optional referral)...</option>
                      {hospitals.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} · ICU {h.icuBedsAvailable} ({h.receivingStatus})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Override or reassignment reason (audit logged)..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>

                  {activeRecs.length === 0 ? (
                    <p className="text-slate-500 py-2">
                      No AVAILABLE units satisfy hard eligibility rules right now. Inspect excluded units below or escalate.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {activeRecs.map((rec, idx) => (
                        <div
                          key={rec.ambulanceId}
                          className="rounded-xl border border-slate-200 p-3 space-y-2 hover:border-[#7025C8]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-[#24123B]">
                                #{idx + 1} · {rec.unitCode} ({rec.category}) · {rec.providerName}
                              </p>
                              <p className="text-slate-600 tabular-nums mt-0.5">
                                {rec.distanceKm} km · {rec.etaMinutes} min ETA · Score:{' '}
                                <strong className="text-[#7025C8]">{rec.totalScore}%</strong>
                              </p>
                              {rec.reasonSummary && (
                                <p className="text-[11px] text-slate-500 mt-0.5">{rec.reasonSummary}</p>
                              )}
                            </div>
                            {canAssign && (
                              <button
                                type="button"
                                onClick={() => handleAssign(rec.ambulanceId, rec.totalScore, idx > 0)}
                                className="rounded-lg bg-[#7025C8] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#5c1da8] shrink-0 cursor-pointer"
                              >
                                {selectedEmergency.assignedAmbulanceId
                                  ? 'Reassign'
                                  : idx === 0
                                    ? 'Approve & Assign'
                                    : 'Override'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeExcluded.length > 0 && (
                    <details className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600">
                      <summary className="font-semibold cursor-pointer text-[#24123B]">
                        Excluded Fleet Units ({activeExcluded.length})
                      </summary>
                      <div className="mt-2 space-y-1">
                        {activeExcluded.map((ex) => (
                          <p key={ex.ambulanceId}>
                            <strong>{ex.unitCode}</strong> ({ex.category}): {ex.reasons.join('; ')}
                          </p>
                        ))}
                      </div>
                    </details>
                  )}
                </div>

                {/* First Responder Parallel Dispatch */}
                {firstResponders.length > 0 && canAssign && (
                  <div className="border-t border-slate-100 pt-3 space-y-2">
                    <p className="font-bold text-[#24123B] flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                      Verified First Responders (Early Stabilisation)
                    </p>
                    <div className="space-y-1.5">
                      {firstResponders.slice(0, 3).map((r) => (
                        <div key={r.id} className="rounded-lg border border-slate-200 p-2 flex items-center justify-between">
                          <div>
                            <p className="font-semibold text-[#24123B]">{r.fullName}</p>
                            <p className="text-[11px] text-slate-500">{r.qualification} · {r.territory}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDispatchResponder(r.id)}
                            className="rounded-lg border border-teal-600 text-teal-700 px-2.5 py-1 text-[11px] font-semibold cursor-pointer hover:bg-teal-50"
                          >
                            Alert Responder
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {subTab === 'triage' && (
              <form onSubmit={handleSaveTriage} className="space-y-3">
                <p className="text-[11px] text-slate-500">
                  Structured intake & priority documentation. Non-diagnostic decision support.
                </p>
                {selectedEmergency.triage?.highRiskFlagsJson && selectedEmergency.triage.highRiskFlagsJson.length > 0 && (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-[11px] text-[#E53935] font-semibold">
                    High-Risk Flags: {selectedEmergency.triage.highRiskFlagsJson.join(' · ')}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Consciousness</label>
                    <select value={consciousness} onChange={(e) => setConsciousness(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                      <option value="ALERT">Alert</option>
                      <option value="VERBAL">Responds to Voice</option>
                      <option value="PAIN">Responds to Pain</option>
                      <option value="UNRESPONSIVE">Unresponsive</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Breathing</label>
                    <select value={breathingStatus} onChange={(e) => setBreathingStatus(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                      <option value="NORMAL">Normal</option>
                      <option value="DIFFICULT">Difficult</option>
                      <option value="SEVERE_DISTRESS">Severe Distress</option>
                      <option value="ABSENT">Absent</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Age Cohort</label>
                    <select value={ageGroup} onChange={(e) => setAgeGroup(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                      <option value="ADULT">Adult</option>
                      <option value="CHILD">Child</option>
                      <option value="INFANT">Infant</option>
                      <option value="ELDERLY">Elderly</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Confirmed Priority</label>
                    <select value={confirmedPriority} onChange={(e) => setConfirmedPriority(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold">
                      <option value="CRITICAL">CRITICAL</option>
                      <option value="HIGH">HIGH</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="STANDARD">STANDARD</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={severeBleeding} onChange={(e) => setSevereBleeding(e.target.checked)} className="accent-[#7025C8]" />
                    Severe bleeding
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={seriousInjury} onChange={(e) => setSeriousInjury(e.target.checked)} className="accent-[#7025C8]" />
                    Serious trauma
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={maternityStatus} onChange={(e) => setMaternityStatus(e.target.checked)} className="accent-[#7025C8]" />
                    Maternity / Obstetric
                  </label>
                </div>

                <textarea
                  rows={2}
                  value={reportedSymptoms}
                  onChange={(e) => setReportedSymptoms(e.target.value)}
                  placeholder="Reported symptoms / mechanism of incident..."
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
                <input
                  type="text"
                  value={knownMedicalInfo}
                  onChange={(e) => setKnownMedicalInfo(e.target.value)}
                  placeholder="Known allergies, conditions, or medications..."
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
                {confirmedPriority !== selectedEmergency.priority && (
                  <input
                    type="text"
                    required
                    value={priorityChangeReason}
                    onChange={(e) => setPriorityChangeReason(e.target.value)}
                    placeholder="Required: reason for changing incident priority..."
                    className="w-full rounded-lg border border-red-300 px-2.5 py-1.5"
                  />
                )}
                {canAssign && (
                  <button type="submit" className="w-full rounded-xl bg-[#7025C8] text-white font-semibold py-2 cursor-pointer">
                    Save Triage & Priority
                  </button>
                )}
              </form>
            )}

            {subTab === 'hospital' && (
              <div className="space-y-3">
                <p className="font-bold text-[#24123B]">Receiving Hospitals & Pre-Arrival Referrals</p>
                {referrals.length > 0 && (
                  <div className="space-y-1.5">
                    {referrals.map((r) => {
                      const hospName = hospitals.find((h) => h.id === r.hospitalId)?.name || 'Hospital';
                      return (
                        <div key={r.id} className="rounded-lg bg-[#F4F0FA] border border-[#7025C8]/20 p-2.5">
                          <div className="flex justify-between font-bold text-[#24123B]">
                            <span>{hospName}</span>
                            <span className="text-[#7025C8]">{r.status}</span>
                          </div>
                          <p className="text-slate-600 mt-0.5">{r.clinicalNotes}</p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2">
                  {hospitals.map((h) => (
                    <div key={h.id} className="rounded-xl border border-slate-200 p-2.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#24123B]">{h.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {h.receivingStatus} · ICU: {h.icuBedsAvailable} ({h.icuStatus.replace(/_/g, ' ')}) · Mat: {h.maternityBedsAvailable}
                          </p>
                        </div>
                        {canAssign && selectedEmergency.assignedAmbulanceId && (
                          <button
                            type="button"
                            onClick={() => handleCreateReferral(h.id)}
                            className="rounded-lg bg-[#24123B] text-white px-2.5 py-1 text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            Refer
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {subTab === 'comms' && (
              <div className="space-y-4">
                <form onSubmit={handleSendMessage} className="space-y-2 border-b border-slate-100 pb-3">
                  <div className="grid grid-cols-2 gap-2">
                    <select value={msgChannel} onChange={(e) => setMsgChannel(e.target.value as typeof msgChannel)} className="rounded-lg border border-slate-200 px-2 py-1.5">
                      <option value="IN_APP">In-App Live</option>
                      <option value="CALL">Voice Call Log</option>
                      <option value="SMS">SMS ({gatewayCaps.termiiSmsConfigured ? 'Termii Ready' : 'Not Configured'})</option>
                      <option value="PUSH">Push ({gatewayCaps.fcmPushConfigured ? 'FCM Ready' : 'Not Configured'})</option>
                      <option value="WHATSAPP">WhatsApp ({gatewayCaps.whatsappConfigured ? 'API Ready' : 'Not Configured'})</option>
                    </select>
                    <select value={msgRecipientType} onChange={(e) => setMsgRecipientType(e.target.value as typeof msgRecipientType)} className="rounded-lg border border-slate-200 px-2 py-1.5">
                      <option value="AMBULANCE_CREW">Ambulance Crew</option>
                      <option value="HOSPITAL">Receiving Hospital</option>
                      <option value="CALLER">Caller / Patient</option>
                      <option value="FIRST_RESPONDER">First Responder</option>
                      <option value="SUPERVISOR">Supervisor</option>
                    </select>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={msgBody}
                      onChange={(e) => setMsgBody(e.target.value)}
                      placeholder="Send dispatch instruction or pre-alert..."
                      className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
                    />
                    <button type="submit" className="rounded-lg bg-[#7025C8] text-white px-3 py-1.5 font-semibold cursor-pointer inline-flex items-center gap-1">
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </div>
                </form>

                <div>
                  <p className="font-bold text-[#24123B] mb-1.5">Communications Log ({messages.length})</p>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {messages.map((m) => (
                      <div key={m.id} className="rounded-lg border border-slate-200 p-2">
                        <div className="flex justify-between text-[11px]">
                          <span className="font-bold text-[#7025C8]">{m.channel} → {m.recipientName}</span>
                          <span className="text-slate-500">{m.deliveryStatus}</span>
                        </div>
                        <p className="text-slate-700 mt-0.5">{m.messageBody}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="font-bold text-[#24123B] mb-1.5">Immutable Incident Timeline ({timeline.length})</p>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {timeline.map((ev) => (
                      <div key={ev.id} className="border-l-2 border-[#7025C8] pl-2.5 py-0.5">
                        <p className="font-semibold text-[#24123B]">
                          {ev.eventType.replace(/_/g, ' ')} · <span className="text-slate-500 font-normal">{ev.actorName}</span>
                        </p>
                        <p className="text-slate-600">{ev.notes}</p>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          {new Date(ev.createdAt).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {subTab === 'copilot' && (
              <div className="space-y-3">
                <div className="rounded-xl bg-[#F4F0FA] border border-[#7025C8]/25 p-3">
                  <p className="font-bold text-[#24123B] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#7025C8]" />
                    AI Dispatch Copilot (Non-Diagnostic Support)
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1">
                    Generates an operational dispatch briefing using anonymised incident metrics. Never replaces human clinical judgement or emergency protocols.
                  </p>
                  <button
                    type="button"
                    onClick={handleRunCopilot}
                    disabled={copilotLoading}
                    className="mt-2.5 rounded-lg bg-[#7025C8] text-white px-3.5 py-1.5 font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {copilotLoading ? 'Generating Brief...' : 'Generate Operational Brief'}
                  </button>
                </div>

                {copilotError && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900">
                    {copilotError}
                  </div>
                )}

                {copilotBrief && (
                  <div className="space-y-2.5">
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="font-bold text-[#24123B]">Operational Summary</p>
                      <p className="text-slate-700 mt-1">{copilotBrief.operationalSummary}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3">
                      <p className="font-bold text-[#24123B]">Suggested Caller Verification Questions</p>
                      <ul className="list-disc pl-4 mt-1 space-y-0.5 text-slate-700">
                        {copilotBrief.suggestedQuestionsForCaller.map((qItem, i) => (
                          <li key={i}>{qItem}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3 space-y-1">
                      <p><strong>Unit Fit:</strong> {copilotBrief.ambulanceSuitabilityNote}</p>
                      <p><strong>Hospital Fit:</strong> {copilotBrief.hospitalSuitabilityNote}</p>
                      <p><strong>Escalation Note:</strong> {copilotBrief.escalationConsideration}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                      <p className="font-bold text-[#24123B]">Pre-Arrival Handover Draft</p>
                      <p className="text-slate-700 mt-1">{copilotBrief.handoverBriefDraft}</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
