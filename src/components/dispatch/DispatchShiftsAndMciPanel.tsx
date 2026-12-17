import React, { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, CalendarClock, CheckCircle2, ClipboardList, Plus, ShieldAlert, Truck } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type {
  AmbulanceRecord,
  DispatcherHandoverRecord,
  DispatcherShiftRecord,
  HospitalRecord,
  MassCasualtyIncidentRecord,
} from '../../types/rapid.ts';

export const DispatchShiftsPanel: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [shifts, setShifts] = useState<DispatcherShiftRecord[]>([]);
  const [handovers, setHandovers] = useState<DispatcherHandoverRecord[]>([]);
  const [snapshot, setSnapshot] = useState<{
    unresolvedCount: number;
    pendingAssignmentsCount: number;
    escalatedCount: number;
    pendingReferralsCount: number;
  } | null>(null);
  const [incomingName, setIncomingName] = useState('');
  const [territory, setTerritory] = useState('Lagos State Corridor');
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [sRes, hRes] = await Promise.all([
      authFetch('/api/v1/dispatch/shifts'),
      authFetch('/api/v1/dispatch/handover'),
    ]);
    const [sData, hData] = await Promise.all([sRes.json(), hRes.json()]);
    if (sRes.ok) setShifts(sData.shifts ?? []);
    if (hRes.ok) {
      setHandovers(hData.handovers ?? []);
      setSnapshot(hData.liveSnapshot ?? null);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/dispatch/handover', {
      method: 'POST',
      body: JSON.stringify({ incomingDispatcherName: incomingName, territory, handoverNotes: notes }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback('Shift handover report generated and logged.');
      setIncomingName('');
      setNotes('');
      await loadData();
    } else {
      setFeedback(data.error || 'Failed to submit handover');
    }
  };

  const handleAcknowledge = async (id: string) => {
    const res = await authFetch(`/api/v1/dispatch/handover/${id}/acknowledge`, { method: 'POST' });
    if (res.ok) {
      setFeedback('Shift handover acknowledged.');
      await loadData();
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {feedback && (
        <div className="rounded-xl bg-[#7025C8]/10 border border-[#7025C8]/25 px-4 py-2.5 font-semibold text-[#24123B]">
          {feedback}
        </div>
      )}

      {snapshot && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-slate-500">Unresolved Incidents</p>
            <p className="text-2xl font-extrabold text-[#24123B] mt-1">{snapshot.unresolvedCount}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-slate-500">Pending Assignments</p>
            <p className="text-2xl font-extrabold text-[#F0A51B] mt-1">{snapshot.pendingAssignmentsCount}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-slate-500">Critical / Escalated</p>
            <p className="text-2xl font-extrabold text-[#E53935] mt-1">{snapshot.escalatedCount}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-slate-500">Pending Referrals</p>
            <p className="text-2xl font-extrabold text-[#7025C8] mt-1">{snapshot.pendingReferralsCount}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#24123B] flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#7025C8]" />
            Generate Shift Handover Report
          </h3>
          <form onSubmit={handleSubmitHandover} className="space-y-3">
            <input
              type="text"
              required
              value={incomingName}
              onChange={(e) => setIncomingName(e.target.value)}
              placeholder="Incoming dispatcher / supervisor name"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <input
              type="text"
              required
              value={territory}
              onChange={(e) => setTerritory(e.target.value)}
              placeholder="Territory corridor"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <textarea
              rows={4}
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Critical incident notes, delayed hospital beds, offline GPS units, standby instructions..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            {canManage && (
              <button type="submit" className="w-full rounded-xl bg-[#7025C8] text-white font-semibold py-2.5 cursor-pointer">
                Submit Formal Handover
              </button>
            )}
          </form>
        </div>

        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#24123B] flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#7025C8]" />
              Active Dispatcher Duty Roster ({shifts.length})
            </h3>
            <div className="divide-y divide-slate-100">
              {shifts.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#24123B]">{s.dispatcherName} · {s.role}</p>
                    <p className="text-slate-500">{s.shiftName} · {s.territory}</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-[#168A50] font-bold">
                    {s.attendanceStatus}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#24123B]">Handover Log ({handovers.length})</h3>
            {handovers.length === 0 ? (
              <p className="text-slate-500">No shift handovers submitted yet.</p>
            ) : (
              <div className="space-y-2.5">
                {handovers.map((h) => (
                  <div key={h.id} className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <p className="font-bold text-[#24123B]">
                        {h.outgoingDispatcherName} → {h.incomingDispatcherName}
                      </p>
                      <span className="font-mono font-bold text-[#7025C8]">{h.status.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="text-slate-600">{h.handoverNotes}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      Snapshot: {h.unresolvedCount} unresolved · {h.pendingAssignmentsCount} pending · {h.escalatedCount} escalated
                    </p>
                    {h.status === 'PENDING_ACKNOWLEDGEMENT' && canManage && (
                      <button
                        type="button"
                        onClick={() => handleAcknowledge(h.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#168A50] text-white px-3 py-1 font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Acknowledge Handover
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const DispatchMassCasualtyPanel: React.FC<{
  ambulances: AmbulanceRecord[];
  hospitals: HospitalRecord[];
}> = ({ ambulances, hospitals }) => {
  const [incidents, setIncidents] = useState<MassCasualtyIncidentRecord[]>([]);
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [stagingArea, setStagingArea] = useState('Forward Triage Tent · Sector A');
  const [estimatedPatients, setEstimatedPatients] = useState(8);
  const [notes, setNotes] = useState('');

  // Add patient tag form
  const [tagCode, setTagCode] = useState('MCI-P01');
  const [triageColor, setTriageColor] = useState<'RED' | 'YELLOW' | 'GREEN' | 'BLACK'>('RED');
  const [conditionSummary, setConditionSummary] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadMci = useCallback(async () => {
    const res = await authFetch('/api/v1/dispatch/mass-casualty');
    const data = await res.json();
    if (res.ok) setIncidents(data.incidents ?? []);
  }, []);

  useEffect(() => {
    loadMci();
  }, [loadMci]);

  const handleDeclare = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/dispatch/mass-casualty', {
      method: 'POST',
      body: JSON.stringify({ title, location, stagingArea, estimatedPatients, notes }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(`Declared ${data.incident.incidentCode} Mass Casualty Command Mode.`);
      setTitle('');
      setLocation('');
      setNotes('');
      await loadMci();
    } else {
      setFeedback(data.error || 'Failed to declare MCI');
    }
  };

  const handleAddPatient = async (incidentId: string) => {
    const res = await authFetch(`/api/v1/dispatch/mass-casualty/${incidentId}/patients`, {
      method: 'POST',
      body: JSON.stringify({ tagCode, triageColor, conditionSummary }),
    });
    if (res.ok) {
      setTagCode(`MCI-P0${Math.floor(2 + Math.random() * 90)}`);
      setConditionSummary('');
      await loadMci();
    }
  };

  const handleAllocateUnit = async (incidentId: string, ambulanceId: string, hospitalId?: string) => {
    await authFetch(`/api/v1/dispatch/mass-casualty/${incidentId}/assign-resources`, {
      method: 'POST',
      body: JSON.stringify({
        ...(ambulanceId ? { ambulanceIds: [ambulanceId] } : {}),
        ...(hospitalId ? { hospitalIds: [hospitalId] } : {}),
      }),
    });
    await loadMci();
  };

  return (
    <div className="space-y-6 text-xs">
      {feedback && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 font-semibold text-[#E53935]">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#E53935] flex items-center gap-2">
            <AlertOctagon className="w-4 h-4" />
            Declare Mass Casualty Incident (MCI)
          </h3>
          <form onSubmit={handleDeclare} className="space-y-2.5">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Incident title (e.g. Third Mainland Multi-Bus Collision)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <input
              type="text"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Exact corridor / bridge / junction"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <input
              type="text"
              required
              value={stagingArea}
              onChange={(e) => setStagingArea(e.target.value)}
              placeholder="Staging area / ambulance rendezvous"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <input
              type="number"
              min={2}
              max={500}
              value={estimatedPatients}
              onChange={(e) => setEstimatedPatients(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Command notes & safety hazards..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
            <button type="submit" className="w-full rounded-xl bg-[#E53935] text-white font-bold py-2.5 cursor-pointer">
              Activate MCI Command
            </button>
          </form>
        </div>

        <div className="lg:col-span-8 space-y-4">
          {incidents.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
              No active Mass Casualty Incidents declared. Standard single-incident dispatch workflows apply.
            </div>
          ) : (
            incidents.map((inc) => (
              <div key={inc.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <p className="font-mono font-bold text-[#E53935] flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4" />
                      {inc.incidentCode} · {inc.status} · Est. {inc.estimatedPatients} Casualties
                    </p>
                    <h4 className="text-sm font-bold text-[#24123B] mt-0.5">{inc.title}</h4>
                    <p className="text-slate-600">{inc.location} · Staging: {inc.stagingArea}</p>
                  </div>
                  <span className="font-semibold text-slate-700">Commander: {inc.commanderName}</span>
                </div>

                {/* Quick Multi-Unit & Hospital Allocation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <p className="font-bold text-[#24123B] mb-1.5 flex items-center gap-1">
                      <Truck className="w-3.5 h-3.5 text-[#7025C8]" />
                      Committed Ambulances ({inc.assignedAmbulanceIdsJson.length})
                    </p>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) handleAllocateUnit(inc.id, e.target.value);
                        e.target.value = '';
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    >
                      <option value="">+ Add available ambulance to MCI...</option>
                      {ambulances
                        .filter((a) => a.status === 'AVAILABLE' && !inc.assignedAmbulanceIdsJson.includes(a.id))
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.unitCode} ({a.category}) · {a.baseLocation}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <p className="font-bold text-[#24123B] mb-1.5">Receiving Hospitals ({inc.participatingHospitalIdsJson.length})</p>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) handleAllocateUnit(inc.id, '', e.target.value);
                        e.target.value = '';
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    >
                      <option value="">+ Link hospital surge capacity...</option>
                      {hospitals
                        .filter((h) => !inc.participatingHospitalIdsJson.includes(h.id))
                        .map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name} (ICU: {h.icuBedsAvailable} · Gen: {h.generalBedsAvailable})
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                {/* Casualty Triage Tag Board */}
                <div className="space-y-2">
                  <p className="font-bold text-[#24123B]">Patient Triage Tags ({inc.patients.length})</p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={tagCode}
                      onChange={(e) => setTagCode(e.target.value)}
                      placeholder="Tag ID"
                      className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                    />
                    <select
                      value={triageColor}
                      onChange={(e) => setTriageColor(e.target.value as typeof triageColor)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold"
                    >
                      <option value="RED">RED (Immediate)</option>
                      <option value="YELLOW">YELLOW (Delayed)</option>
                      <option value="GREEN">GREEN (Minor)</option>
                      <option value="BLACK">BLACK (Expectant)</option>
                    </select>
                    <input
                      type="text"
                      value={conditionSummary}
                      onChange={(e) => setConditionSummary(e.target.value)}
                      placeholder="Condition / evacuation notes"
                      className="flex-1 min-w-[160px] rounded-lg border border-slate-200 px-2.5 py-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddPatient(inc.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#24123B] text-white px-3 py-1.5 font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Log Casualty
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {inc.patients.map((pt) => (
                      <div key={pt.id} className="rounded-lg border border-slate-200 p-2.5 flex items-center justify-between">
                        <div>
                          <p className="font-mono font-bold text-[#24123B]">{pt.tagCode} · {pt.triageColor}</p>
                          <p className="text-slate-600">{pt.conditionSummary || 'Triage recorded'}</p>
                        </div>
                        <span className="text-[11px] font-semibold text-[#7025C8]">{pt.status.replace(/_/g, ' ')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
